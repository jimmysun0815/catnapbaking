import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { z } from "zod";
import { adminRequest, fail } from "@/lib/admin-api";
import { isMarketRequest } from "@/lib/admin-guard";
import { getFlavoursForAdmin } from "@/lib/data";
import { MARKET_METHODS, marketTotal } from "@/lib/market";
import { applyMarketIntent, applyMarketSession, getMarketEvent } from "@/lib/market-server";
import { INTEGRATION_ID, stripe } from "@/lib/stripe";
import { SITE_URL } from "@/lib/site";

const SaleBody = z.object({
  /** 收银页生成。同一笔重复提交只记一次 */
  id: z.string().uuid(),
  eventId: z.string().uuid(),
  items: z.array(z.object({ flavour_id: z.string(), count: z.number().int().min(1).max(500) })).min(1),
  method: z.enum(MARKET_METHODS),
  /** 手动改的总价（抹零、送人）。不传就按活动价算 */
  totalCents: z.number().int().min(0).max(1_000_000).optional(),
  note: z.string().trim().max(200).optional(),
  /** 收银 App 直接碰卡：先建付款、等手机收到钱再算成交。网页上的「碰卡」是收完手动记，不带这个 */
  terminal: z.boolean().optional(),
});

/** Stripe 单笔最低 $0.50 */
const STRIPE_MIN_CENTS = 50;

/** 记一笔销售。扫码付返回二维码、App 碰卡返回付款密钥，先记成「等待付款」；其他方式是店主已经收到钱了，直接算成交 */
export async function POST(req: Request) {
  const r = await adminRequest(req, SaleBody, isMarketRequest);
  if ("error" in r) return r.error;
  const { db, body: b } = r;

  const event = await getMarketEvent(b.eventId);
  if (!event) return fail("活动不存在", 404);
  if (event.closed) return fail("这场活动已经结束了，要继续卖请先重新打开。", 409);

  const names = new Map((await getFlavoursForAdmin()).map((f) => [f.id, f.name_zh]));
  if (b.items.some((i) => !names.has(i.flavour_id))) return fail("口味不存在，请刷新页面", 400);
  const items = b.items.map((i) => ({ ...i, name: names.get(i.flavour_id)! }));
  const cookies = items.reduce((n, i) => n + i.count, 0);
  const total = b.totalCents ?? marketTotal(event, cookies);

  const qr = b.method === "card_qr";
  const tap = b.method === "card_tap" && !!b.terminal;
  const s = qr || tap ? stripe() : null;
  if ((qr || tap) && !s) return fail("还没有配置 Stripe，不能刷卡。", 503);
  if ((qr || tap) && total < STRIPE_MIN_CENTS) return fail("刷卡最低 $0.50", 400);

  const { error } = await db.from("market_sales").insert({
    id: b.id, event_id: event.id, items, cookies, total_cents: total,
    method: b.method, status: qr || tap ? "pending" : "paid", note: b.note || null,
  });
  // 23505 = 这一笔已经记过了（上次提交成功但回应没收到），接着往下走就行
  if (error && error.code !== "23505") return fail(error.message);
  if (!s) return NextResponse.json({ ok: true, id: b.id });

  const { data: sale, error: readErr } = await db.from("market_sales")
    .select("total_cents, status").eq("id", b.id).single();
  if (readErr) return fail(readErr.message);
  if (sale.status !== "pending") return NextResponse.json({ ok: true, id: b.id, status: sale.status });

  if (tap) {
    try {
      // interac_present：加拿大借记卡。它只能一步扣款，所以用 automatic
      const pi = await s.paymentIntents.create({
        amount: sale.total_cents,
        currency: "cad",
        payment_method_types: ["card_present", "interac_present"],
        capture_method: "automatic",
        description: `线下活动 · ${event.name} · ${cookies} 块`,
        metadata: { market_sale_id: b.id, integration: INTEGRATION_ID },
      }, { idempotencyKey: `market-tap-${b.id}` });
      const { error: saveErr } = await db.from("market_sales")
        .update({ payment_intent_ref: pi.id }).eq("id", b.id);
      if (saveErr) throw new Error(saveErr.message);
      return NextResponse.json({ ok: true, id: b.id, status: "pending", clientSecret: pi.client_secret });
    } catch (e) {
      // 密钥没给到手机，不会有人付这一笔
      await db.from("market_sales").update({ status: "void" }).eq("id", b.id).eq("status", "pending");
      return fail(`创建付款失败：${e instanceof Error ? e.message : String(e)}`, 502);
    }
  }

  try {
    const session = await s.checkout.sessions.create({
      mode: "payment",
      // 现场只收卡（含 Apple Pay / Google Pay）：当场到账，不出现分期和延迟到账的方式
      payment_method_types: ["card"],
      line_items: [{
        quantity: 1,
        price_data: {
          currency: "cad",
          unit_amount: sale.total_cents,
          product_data: { name: `Cat Nap Baking cookies × ${cookies}`, description: event.name },
        },
      }],
      metadata: { market_sale_id: b.id, integration: INTEGRATION_ID },
      payment_intent_data: { metadata: { market_sale_id: b.id }, description: `线下活动 · ${event.name}` },
      success_url: `${SITE_URL}/zh/market-thanks`,
    }, { idempotencyKey: `market-${b.id}` });
    const { error: saveErr } = await db.from("market_sales")
      .update({ stripe_session_id: session.id }).eq("id", b.id);
    if (saveErr) throw new Error(saveErr.message);
    const image = await QRCode.toDataURL(session.url!, { margin: 2, width: 640, errorCorrectionLevel: "L" });
    return NextResponse.json({ ok: true, id: b.id, status: "pending", qr: image });
  } catch (e) {
    // 码没给顾客看到，不会有人付这一笔
    await db.from("market_sales").update({ status: "void" }).eq("id", b.id).eq("status", "pending");
    return fail(`生成付款码失败：${e instanceof Error ? e.message : String(e)}`, 502);
  }
}

const ActionBody = z.object({ id: z.string().uuid(), action: z.enum(["check", "void"]) });

/** check：去 Stripe 查扫码付到账没有。void：记错了，作废（留底，不删） */
export async function PATCH(req: Request) {
  const r = await adminRequest(req, ActionBody, isMarketRequest);
  if ("error" in r) return r.error;
  const { db, body: { id, action } } = r;

  const { data: sale, error } = await db.from("market_sales")
    .select("status, method, stripe_session_id, payment_intent_ref").eq("id", id).maybeSingle();
  if (error) return fail(error.message);
  if (!sale) return fail("这笔记录不存在", 404);

  let status = sale.status as string;
  try {
    const s = stripe();
    if (status === "pending" && sale.method === "card_tap" && sale.payment_intent_ref && s) {
      let pi = await s.paymentIntents.retrieve(sale.payment_intent_ref);
      // 先在 Stripe 取消再作废，免得作废以后还扣到钱
      if (action === "void" && pi.status !== "succeeded" && pi.status !== "canceled") {
        pi = await s.paymentIntents.cancel(pi.id).catch(() => s.paymentIntents.retrieve(pi.id));
      }
      status = await applyMarketIntent(id, pi);
      if (action === "void" && status === "paid") return fail("顾客刚刚已经付款成功了，这笔算成交。", 409);
      if (action === "void" && status === "pending") return fail("这笔付款正在处理，稍后再试。", 409);
    }
    if (status === "pending" && sale.stripe_session_id && s) {
      let session = await s.checkout.sessions.retrieve(sale.stripe_session_id);
      // 先让付款码失效再作废，免得作废以后顾客还能付
      if (action === "void" && session.status === "open") {
        // 顾客可能正好在这一刻付完：失效会报错，再查一次真实状态
        session = await s.checkout.sessions.expire(session.id)
          .catch(() => s.checkout.sessions.retrieve(session.id));
      }
      status = (await applyMarketSession(session)) ?? status;
      if (action === "void" && status === "paid") return fail("顾客刚刚已经付款成功了，这笔算成交。", 409);
      if (action === "void" && status === "pending" && session.status !== "expired") {
        return fail("这笔付款正在处理，稍后再试。", 409);
      }
    }
  } catch (e) {
    return fail(`连接 Stripe 失败：${e instanceof Error ? e.message : String(e)}`, 502);
  }
  if (action === "check") return NextResponse.json({ ok: true, status });

  // 有 payment_intent_ref 的碰卡单是 App 收的；没有的是手动记的，可以直接作废
  if (status === "paid" && (sale.method === "card_qr" || (sale.method === "card_tap" && sale.payment_intent_ref))) {
    return fail("顾客已经付了款。要取消请在 Stripe 里退款，退款后这里会自动标为已退款。Interac 借记卡不能在 Stripe 后台退，请退现金。", 409);
  }
  const { error: voidErr } = await db.from("market_sales")
    .update({ status: "void" }).eq("id", id).in("status", ["pending", "paid"]);
  if (voidErr) return fail(voidErr.message);
  return NextResponse.json({ ok: true, status: "void" });
}
