import type Stripe from "stripe";
import { serviceClient } from "./supabase";
import type { MarketEvent, MarketSale } from "./market";

/** 线下活动的读写。只在服务端用 */

const SALE_COLS = "id, event_id, items, cookies, total_cents, method, status, note, created_at";

/** ready = false：迁移 018 还没执行 */
export async function getMarketEvents(): Promise<{ ready: boolean; events: MarketEvent[]; sales: MarketSale[] }> {
  const db = serviceClient();
  if (!db) return { ready: false, events: [], sales: [] };
  const { data, error } = await db.from("market_events").select("*").order("event_date", { ascending: false });
  if (error) {
    console.error("[market] 读取活动失败", error.message);
    return { ready: false, events: [], sales: [] };
  }
  const lists = await Promise.all((data as MarketEvent[]).map((e) => getMarketSales(e.id)));
  return { ready: true, events: data as MarketEvent[], sales: lists.flat() };
}

export async function getMarketEvent(id: string): Promise<MarketEvent | null> {
  const db = serviceClient();
  if (!db || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await db.from("market_events").select("*").eq("id", id).maybeSingle();
  return (data as MarketEvent | null) ?? null;
}

/** 一场活动的全部销售，新的在前。Supabase 一次最多返回 1000 行，所以分页取完 */
export async function getMarketSales(eventId: string): Promise<MarketSale[]> {
  const db = serviceClient();
  if (!db) return [];
  const out: MarketSale[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("market_sales").select(SALE_COLS)
      .eq("event_id", eventId).order("created_at", { ascending: false }).order("id")
      .range(from, from + 999);
    // 宁可报错也不能少算：这一页的数字要拿去捐款
    if (error) throw new Error(error.message);
    out.push(...(data as MarketSale[]));
    if (data.length < 1000) return out;
  }
}

/**
 * 按 Stripe 结账会话的真实状态更新一笔扫码付。webhook 和收银页的轮询都走这里，谁先到都一样。
 * 返回更新后的状态；不是线下活动的会话返回 null。
 */
export async function applyMarketSession(session: Stripe.Checkout.Session): Promise<MarketSale["status"] | null> {
  const saleId = session.metadata?.market_sale_id;
  const db = serviceClient();
  if (!saleId || !db) return null;

  if (session.status === "complete" && session.payment_status === "paid") {
    const pi = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null;
    // 钱真的到了就算数，哪怕这笔刚被作废。已退款的不能改回来（webhook 可能重推）
    const { error } = await db.from("market_sales")
      .update({ status: "paid", payment_intent_ref: pi, stripe_session_id: session.id })
      .eq("id", saleId).in("status", ["pending", "void"]);
    if (error) throw new Error(error.message);
  } else if (session.status === "expired") {
    const { error } = await db.from("market_sales").update({ status: "void" })
      .eq("id", saleId).eq("status", "pending");
    if (error) throw new Error(error.message);
  }
  const { data, error } = await db.from("market_sales").select("status").eq("id", saleId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.status as MarketSale["status"]) ?? null;
}

/**
 * App 碰卡的一笔：按 Stripe 里的真实状态更新。App 收款后、作废前、打开活动时都会来查，
 * 所以就算手机在付款成功那一刻断网或关机，之后也能补上。
 */
export async function applyMarketIntent(saleId: string, pi: Stripe.PaymentIntent): Promise<MarketSale["status"]> {
  const db = serviceClient();
  if (!db) throw new Error("数据库未连接");
  if (pi.status === "succeeded") {
    const { error } = await db.from("market_sales").update({ status: "paid" })
      .eq("id", saleId).in("status", ["pending", "void"]);
    if (error) throw new Error(error.message);
  } else if (pi.status === "canceled") {
    const { error } = await db.from("market_sales").update({ status: "void" })
      .eq("id", saleId).eq("status", "pending");
    if (error) throw new Error(error.message);
  }
  const { data, error } = await db.from("market_sales").select("status").eq("id", saleId).single();
  if (error) throw new Error(error.message);
  return data.status as MarketSale["status"];
}

/** 补查一场活动里还挂着「等待付款」的碰卡单。查不到的留着，下次再查 */
export async function syncPendingTaps(s: Stripe, eventId: string): Promise<void> {
  const db = serviceClient();
  if (!db) return;
  const { data } = await db.from("market_sales").select("id, payment_intent_ref")
    .eq("event_id", eventId).eq("status", "pending").eq("method", "card_tap")
    .not("payment_intent_ref", "is", null).limit(20);
  await Promise.all((data ?? []).map(async (x) => {
    try { await applyMarketIntent(x.id, await s.paymentIntents.retrieve(x.payment_intent_ref)); }
    catch (e) { console.error("[market] 补查碰卡失败", x.id, e); }
  }));
}

/** 在 Stripe 里退了款的扫码单标成已退款。不是线下活动的付款返回 false */
export async function markMarketRefunded(paymentIntentRef: string): Promise<boolean> {
  const db = serviceClient();
  if (!db) return false;
  const { data, error } = await db.from("market_sales").update({ status: "refunded" })
    .eq("payment_intent_ref", paymentIntentRef).select("id");
  // 迁移 018 没执行时表不存在：当作不是线下单，网站订单的退款照常处理
  if (error) { console.error("[market] 查退款失败", error.message); return false; }
  return !!data?.length;
}
