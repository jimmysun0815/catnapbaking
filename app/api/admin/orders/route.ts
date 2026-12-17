import { NextResponse } from "next/server";
import { z } from "zod";
import { adminRequest, fail } from "@/lib/admin-api";
import { getBatchById, getFlavours, getProducts } from "@/lib/data";
import { offeredFlavours, mixComponents, splitMix } from "@/lib/mix";
import { createManualOrder, MANUAL_PAYMENT_METHODS } from "@/lib/orders";
import { sendReceipt } from "@/lib/email";
import type { MixPart } from "@/lib/types";
import { isAdminRequest } from "@/lib/admin-guard";
import { serviceClient } from "@/lib/supabase";
import { isManualOrder } from "@/lib/payment-methods";

/**
 * 删除订单。只删后台手动加的单（加错批次、顾客不要了），删掉后这一批的成交数和产能马上回来。
 *
 * 网站上付过款的单不能删：钱已经通过 Stripe / e-Transfer 收了，删了账就对不上。
 * 那种要在 Stripe 里退款，webhook 会把单标成「已退款」，自动不计入出货。
 * 订单明细和优惠券核销记录随订单级联删除；e-Transfer 到账记录里的关联置空。
 */
export async function DELETE(req: Request) {
  if (!(await isAdminRequest())) return fail("forbidden", 403);
  const db = serviceClient();
  if (!db) return fail("数据库未连接。", 503);

  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail("缺少订单 id", 400);

  const { data: order, error } = await db.from("orders")
    .select("id, order_no, payment_method, payment_ref, payment_intent_ref, etransfer_amount_cents")
    .eq("id", id).maybeSingle();
  if (error) return fail(error.message);
  if (!order) return fail("订单已经不存在了，请刷新页面。", 404);
  if (!isManualOrder(order)) {
    return fail("这是网站上付款的订单，不能直接删。要取消请在 Stripe 里退款，退款后会自动标为已退款、不计入出货。", 409);
  }

  const { error: delErr } = await db.from("orders").delete().eq("id", id);
  if (delErr) return fail(delErr.message);
  console.info("[admin] 删除手动订单", order.order_no);
  return NextResponse.json({ ok: true, orderNo: order.order_no });
}

/**
 * 取货核对用：改一张订单的取货状态和备注。
 *
 * 只在「已付款之后」的几个状态之间切换：
 *   paid 已付款 → packed 已打包 → picked_up 已取货
 *   no_show 到点没来
 * 待付款、已过期、已取消、已退款的单不归这里管，接口不会动它们 ——
 * 否则手一滑就能把一张没付钱的单标成已取货。
 */
const FULFILMENT = ["paid", "packed", "picked_up", "no_show"] as const;

const Body = z.object({
  id: z.string().uuid(),
  status: z.enum(FULFILMENT).optional(),
  // null 或空串 = 清空备注
  admin_note: z.string().trim().max(500).nullable().optional(),
});

export async function PATCH(req: Request) {
  const r = await adminRequest(req, Body);
  if ("error" in r) return r.error;
  const { db, body: b } = r;

  const patch: Record<string, unknown> = {};
  if (b.status) {
    patch.status = b.status;
    // 取货时间只在标成已取货时记，撤销就清掉
    patch.picked_up_at = b.status === "picked_up" ? new Date().toISOString() : null;
  }
  if (b.admin_note !== undefined) patch.admin_note = b.admin_note || null;
  if (Object.keys(patch).length === 0) return fail("没有要改的内容", 400);

  const { data, error } = await db.from("orders")
    .update(patch).eq("id", b.id).in("status", [...FULFILMENT])
    .select("id, status, picked_up_at, admin_note");
  if (error) return fail(error.message);
  if (!data?.length) return fail("这张订单不在可取货的状态（可能没付款或已退款），请刷新页面。", 409);

  return NextResponse.json({ ok: true, order: data[0] });
}

/**
 * 后台手动添加订单：现金、线下转账等不走网站结账的单。
 *
 * 和网站结账的区别：
 *   - 已截单的批次也能加（取货当天现场买的、截单后微信找来的）
 *   - 超出产能或时段名额时先返回 needsForce，店主在页面上确认后带 force 再提交
 *   - 选了「取货时再收款」就不发收据：收据上写的是「付款已经收到」
 */
const CreateBody = z.object({
  batchId: z.string().uuid(),
  // null = 之后微信约取货时间
  slotId: z.string().uuid().nullable(),
  items: z.array(z.object({
    variantId: z.string().uuid(),
    flavourId: z.string().uuid().nullable(),
    quantity: z.number().int().positive().max(200),
  })).min(1, "至少选一盒"),
  contact: z.object({
    name: z.string().trim().min(1, "请填顾客姓名").max(80),
    phone: z.string().trim().max(40).default(""),
    email: z.union([z.string().trim().email("邮箱格式不对"), z.literal("")]).default(""),
    wechatId: z.string().trim().max(60).default(""),
    giftMessage: z.string().trim().max(300).default(""),
  }),
  channel: z.enum(["web", "wechat", "b2b", "platform"]).default("wechat"),
  paymentMethod: z.enum(MANUAL_PAYMENT_METHODS),
  collectAtPickup: z.boolean().default(false),
  // null = 按价格算
  totalCents: z.number().int().min(0).max(10_000_000).nullable().default(null),
  adminNote: z.string().trim().max(500).default(""),
  sendReceipt: z.boolean().default(false),
  force: z.boolean().default(false),
});

export async function POST(req: Request) {
  const r = await adminRequest(req, CreateBody);
  if ("error" in r) return r.error;
  const { db, body: b } = r;

  const batch = await getBatchById(b.batchId);
  if (!batch) return fail("找不到这个批次，请刷新页面。", 404);
  if (!["open", "closed"].includes(batch.status)) {
    return fail("这个批次已经完成或取消了，不能再加订单。", 409);
  }
  const slot = b.slotId ? batch.slots.find((s) => s.id === b.slotId) : null;
  if (b.slotId && !slot) return fail("这个取货时间不属于所选批次，请刷新页面。", 400);

  const [products, flavours] = await Promise.all([getProducts(), getFlavours()]);
  const variants = products.flatMap((p) => p.variants);
  const offered = offeredFlavours(batch, flavours);
  const allowed = new Set(offered.map((f) => f.id));
  const components = mixComponents(offered);

  const lines: { variant: (typeof variants)[number]; quantity: number; flavourId: string | null; mixSplit: MixPart[] | null }[] = [];
  for (const it of b.items) {
    const variant = variants.find((v) => v.id === it.variantId);
    if (!variant) return fail("有规格已经下架了，请刷新页面。", 400);
    let flavourId = it.flavourId;
    let mixSplit: MixPart[] | null = null;
    if (allowed.size > 0) {
      if (!flavourId || !allowed.has(flavourId)) return fail("有口味这一期不卖，请刷新页面重新选。", 400);
      const flavour = flavours.find((f) => f.id === flavourId);
      if (flavour?.is_mix) mixSplit = splitMix(variant.cookie_count, components);
    } else {
      flavourId = null;
    }
    lines.push({ variant, quantity: it.quantity, flavourId, mixSplit });
  }

  // 产能和时段：只提醒，店主确认后可以超
  if (!b.force) {
    const boxes = lines.reduce((n, l) => n + l.quantity, 0);
    const warnings: string[] = [];
    if (batch.boxes_taken + boxes > batch.capacity_boxes) {
      warnings.push(`这一批已成交 ${batch.boxes_taken} 盒，加上这单 ${boxes} 盒会超过产能 ${batch.capacity_boxes} 盒。`);
    }
    if (slot && slot.orders_taken >= slot.max_orders) {
      warnings.push(`这个取货时段已经有 ${slot.orders_taken} 单，名额是 ${slot.max_orders} 单。`);
    }
    if (warnings.length) {
      return NextResponse.json({ error: warnings.join(" "), needsForce: true }, { status: 409 });
    }
  }

  // 邮箱对得上注册用户的，挂到他的账户下，「我的订单」里能看到
  let profileId: string | null = null;
  if (b.contact.email) {
    const { data: p } = await db.from("profiles").select("id")
      .ilike("email", b.contact.email.replace(/[%_\\]/g, "\\$&")).limit(1).maybeSingle();
    profileId = p?.id ?? null;
  }

  const note = [b.collectAtPickup ? "【取货时收款】" : "", b.adminNote].filter(Boolean).join(" ") || null;

  let created: Awaited<ReturnType<typeof createManualOrder>>;
  try {
    created = await createManualOrder({
      batch, slotId: b.slotId, lines,
      contact: {
        name: b.contact.name, phone: b.contact.phone, email: b.contact.email,
        wechatId: b.contact.wechatId, giftMessage: b.contact.giftMessage,
      },
      channel: b.channel,
      paymentMethod: b.paymentMethod,
      totalCents: b.totalCents,
      adminNote: note,
      profileId,
    });
  } catch (e) {
    console.error("[admin] 手动建单失败", e);
    return fail(e instanceof Error ? e.message : "建单失败");
  }

  let receipt: "sent" | "skipped" | "failed" = "skipped";
  if (b.sendReceipt && b.contact.email && !b.collectAtPickup) {
    receipt = await sendReceipt(created.orderId, "zh").then(() => "sent" as const).catch((e) => {
      console.error("[admin] 手动订单收据发送失败", created.orderNo, e);
      return "failed" as const;
    });
  }

  return NextResponse.json({ ok: true, orderNo: created.orderNo, total: created.total, receipt });
}
