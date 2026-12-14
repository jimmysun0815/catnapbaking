import { serviceClient } from "./supabase";
import { effectivePrice } from "./data";
import { sendReceipt } from "./email";
import { notifyPaid } from "./notify";
import { stripe } from "./stripe";
import type { Batch, Locale, MixPart, Variant } from "./types";
import { readAttribution } from "./attribution-server";
import { ITEMS_WITH_FLAVOUR } from "./order-label";
import { shopParts } from "./time";

/**
 * 订单状态机。模拟支付和以后的 Stripe webhook 都调这里，
 * 换成真支付时只要改调用方，状态流转逻辑一行不用动。
 */

/** 名额锁定时长。接入 Stripe 后与 Checkout Session 的 expires_at 保持一致 */
export const HOLD_MINUTES = 30;

export type LineInput = { variantId: string; quantity: number; flavourId: string | null };

/** 订单号前半段：CN-YYMMDD，取这一批的截单日（店铺时间） */
export function orderNoPrefix(batch: Pick<Batch, "closes_at">): string {
  const p = shopParts(batch.closes_at);
  const z = (n: number) => String(n).padStart(2, "0");
  return `CN-${String(p.year).slice(2)}${z(p.month)}${z(p.day)}`;
}

/**
 * 这一批的下一个顺序号：找出同一前缀下最大的号再加一，补齐三位。
 * 按前缀而不是按批次找：两个批次截单日恰好相同时也不会撞号。
 * 过期、取消的单也占号，所以号码可能跳过几个，不影响使用。
 */
async function nextOrderNo(db: NonNullable<ReturnType<typeof serviceClient>>, prefix: string): Promise<string> {
  const { data, error } = await db.from("orders").select("order_no").like("order_no", `${prefix}-%`);
  if (error) throw new Error(error.message);
  const max = (data ?? []).reduce((m, r) => {
    const n = parseInt(String(r.order_no).slice(prefix.length + 1), 10);
    return Number.isFinite(n) && n > m ? n : m;
  }, 0);
  return `${prefix}-${String(max + 1).padStart(3, "0")}`;
}

/** 占着名额的状态：已付款的，加上还在锁定窗口内的未付款单 */
export const PAID_STATUSES = ["paid", "packed", "picked_up", "no_show"] as const;

/** 建单后复核发现名额已被别人占走。调用方据此给顾客一个明确的说法 */
export class OrderRejected extends Error {
  constructor(public code: "not enough capacity" | "all held" | "slot unavailable", public remaining?: number) {
    super(code);
  }
}

export type Contact = { name: string; phone: string; email: string; giftMessage?: string | null };

/**
 * 超卖余量。
 *
 * 「售罄」只看已付款的数量：设计 100 盒，真有 100 盒付完款才显示售罄。
 * 还在结账中的人不算进售罄，他们之后付了款照样认 —— 所以实际成交可能略多于 100。
 * 为了不至于多太多，给「已付款 + 结账中」设一个硬上限：产能 + 10%。
 * 到了这个数，新来的人先拦在结账之前，告诉他售罄；已经进了结账页的不受影响。
 *
 * 比例可用环境变量 OVERSELL_PERCENT 调整（填 0 即完全不超卖）。
 * 余量向上取整，产能或时段再小也至少留 1 个。
 */
const OVERSELL_PERCENT = (() => {
  const raw = process.env.OVERSELL_PERCENT;
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 100) : 10;
})();

/** 标称上限对应的硬上限：超过这个数才真的拒单 */
export function hardLimit(nominal: number): number {
  if (OVERSELL_PERCENT === 0) return nominal;
  return nominal + Math.max(1, Math.ceil(nominal * OVERSELL_PERCENT / 100));
}

/** 校验批次、产能、时段，全部通过才建单。返回不可下单的原因 */
export function validateOrder(
  batch: Batch | null, batchId: string, slotId: string | null, boxes: number
): { ok: true } | { ok: false; error: string; status: number; remaining?: number } {
  if (!batch || batch.id !== batchId || batch.status !== "open") {
    return { ok: false, error: "batch not open", status: 409 };
  }
  if (new Date(batch.closes_at).getTime() < Date.now()) {
    return { ok: false, error: "ordering closed", status: 409 };
  }
  // 付满了就是售罄
  if (batch.boxes_taken >= batch.capacity_boxes) {
    return { ok: false, error: "not enough capacity", status: 409, remaining: 0 };
  }
  // 没付满，但加上正在结账的人已经顶到硬上限：先不放新人进结账
  const held = batch.boxes_held ?? batch.boxes_taken;
  const room = hardLimit(batch.capacity_boxes) - held;
  if (boxes > room) {
    return room > 0
      ? { ok: false, error: "not enough capacity", status: 409, remaining: room }
      : { ok: false, error: "all held", status: 409, remaining: 0 };
  }
  // slotId 为 null = 顾客选了「之后联系约时间」，不占任何一天的名额
  if (slotId === null) return { ok: true };
  const slot = batch.slots.find((s) => s.id === slotId);
  if (!slot || slot.orders_taken >= slot.max_orders
      || (slot.orders_held ?? slot.orders_taken) >= hardLimit(slot.max_orders)) {
    return { ok: false, error: "slot unavailable", status: 409 };
  }
  return { ok: true };
}

/** 建一条 pending 订单，占住名额。返回订单号与总额（分） */
export async function createPendingOrder(args: {
  batch: Batch;
  /** null = 之后微信约取货时间 */
  slotId: string | null;
  lines: { variant: Variant; quantity: number; flavourId: string | null; mixSplit?: MixPart[] | null }[];
  contact: Contact;
  profileId?: string | null;
  channel?: "web" | "wechat" | "b2b" | "platform";
}): Promise<{ orderNo: string; orderId: string | null; subtotal: number; expiresAt: Date }> {
  const { batch, slotId, lines, contact, profileId = null, channel = "web" } = args;

  // 单价永远由服务端算，不信任浏览器传来的金额
  const subtotal = lines.reduce((sum, l) => sum + effectivePrice(batch, l.variant, l.flavourId) * l.quantity, 0);
  const prefix = orderNoPrefix(batch);
  const expiresAt = new Date(Date.now() + HOLD_MINUTES * 60_000);

  const db = serviceClient();
  // 演示模式没有数据库可数，给一个看起来像的号
  if (!db) {
    return { orderNo: `${prefix}-${100 + Math.floor(Math.random() * 900)}`, orderId: null, subtotal, expiresAt };
  }

  // 流量归因。和 channel 不是一回事：channel 是销售渠道（web/wechat/b2b），
  // 这里记的是顾客怎么找到我们的
  const attr = await readAttribution();

  // 顺序号是「先数再写」，开单那一刻几个人同时下单会算出同一个号。
  // 撞了唯一索引就稍等一下重新数，而不是让顾客看到一条数据库报错
  let orderNo = await nextOrderNo(db, prefix);
  let data: { id: string } | null = null;
  for (let attempt = 0; attempt < 10 && !data; attempt++) {
    const res = await db.from("orders").insert({
      ...attr,
      order_no: orderNo,
      batch_id: batch.id,
      slot_id: slotId,
      profile_id: profileId,
      contact_name: contact.name,
      contact_phone: contact.phone,
      contact_email: contact.email,
      gift_message: contact.giftMessage ?? null,
      status: "pending",
      channel,
      subtotal_cents: subtotal,
      total_cents: subtotal,
      expires_at: expiresAt.toISOString(),
    }).select("id").single();
    if (!res.error) { data = res.data; break; }
    if (res.error.code !== "23505") throw new Error(res.error.message);
    // 随机等一小会儿，免得几个同时撞号的请求又一起算出同一个号
    await new Promise((r) => setTimeout(r, 20 + Math.random() * 120));
    orderNo = await nextOrderNo(db, prefix);
  }
  if (!data) throw new Error("could not allocate an order number");
  const orderId = data.id;

  const cancel = () => db.from("orders")
    .update({ status: "cancelled", expires_at: null }).eq("id", orderId);

  const { error: itemErr } = await db.from("order_items").insert(
    lines.map((l) => ({
      order_id: orderId,
      variant_id: l.variant.id,
      flavour_id: l.flavourId,
      quantity: l.quantity,
      unit_price_cents: effectivePrice(batch, l.variant, l.flavourId),   // 价格快照
      variant_name_zh: l.variant.name_zh,
      variant_name_en: l.variant.name_en,
      cookie_count: l.variant.cookie_count,
      // 只有混装才写这一列：迁移 015 之前没有它，普通订单照常能下
      ...(l.mixSplit ? { mix_split: l.mixSplit } : {}),
    }))
  );
  if (itemErr) {
    await cancel();   // 别留一张没有明细的空单
    throw new Error(itemErr.message);
  }

  // 建单后复核。validateOrder 是「先查后写」，并发时几个人查到的都是「还有位」，
  // 都会建单成功。这里把自己这单算进去，按「已付款 + 结账中」再数一遍，
  // 超过硬上限才撤回自己。batch_usage 视图数的正是这个口径
  const slot = slotId ? batch.slots.find((s) => s.id === slotId) : undefined;
  const [{ data: usage }, { data: slotOrders }] = await Promise.all([
    db.from("batch_usage").select("boxes_taken").eq("batch_id", batch.id).maybeSingle(),
    // 没选日子的单不用复核时段名额
    slotId
      ? db.from("orders").select("id, status, expires_at").eq("slot_id", slotId)
          .in("status", [...PAID_STATUSES, "pending"])
      : Promise.resolve({ data: [] as { id: string; status: string; expires_at: string | null }[] }),
  ]);
  const now = Date.now();
  const slotTaken = (slotOrders ?? []).filter((o) =>
    o.status !== "pending" || (o.expires_at && new Date(o.expires_at).getTime() > now)
  ).length;

  if (usage && usage.boxes_taken > hardLimit(batch.capacity_boxes)) {
    await cancel();
    const mine = lines.reduce((n, l) => n + l.quantity, 0);
    const room = Math.max(0, hardLimit(batch.capacity_boxes) - (usage.boxes_taken - mine));
    throw new OrderRejected(room > 0 ? "not enough capacity" : "all held", room);
  }
  if (slot && slotTaken > hardLimit(slot.max_orders)) {
    await cancel();
    throw new OrderRejected("slot unavailable");
  }

  return { orderNo, orderId, subtotal, expiresAt };
}

export { MANUAL_PAYMENT_METHODS, type ManualPaymentMethod } from "./payment-methods";
import type { ManualPaymentMethod } from "./payment-methods";

/**
 * 后台手动建单：顾客用现金或其他线下方式付款，由店主直接录进来。
 *
 * 和网站下单的区别：
 *   - 直接是 paid，不经过 pending，也没有 30 分钟锁定。这样它和网站订单一样
 *     计入产能、出现在烘焙清单和取货核对里，取货前一天也会收到提醒邮件（填了邮箱的话）
 *   - 不记流量归因：请求是店主的浏览器发的，记下来就把店主当成顾客了
 *   - 产能和时段的检查放在调用方（接口）里，店主确认后可以超出，这里不再复核
 *   - 可以改实收金额（熟人价、抹零），和按价格算出来的差额记在 discount_cents
 */
export async function createManualOrder(args: {
  batch: Batch;
  /** null = 之后微信约取货时间 */
  slotId: string | null;
  lines: { variant: Variant; quantity: number; flavourId: string | null; mixSplit?: MixPart[] | null }[];
  contact: Contact & { wechatId?: string | null };
  channel: "web" | "wechat" | "b2b" | "platform";
  paymentMethod: ManualPaymentMethod;
  /** 实收金额（分）。null = 按价格算 */
  totalCents: number | null;
  adminNote: string | null;
  profileId: string | null;
}): Promise<{ orderNo: string; orderId: string; subtotal: number; total: number }> {
  const { batch, slotId, lines, contact, channel, paymentMethod, totalCents, adminNote, profileId } = args;

  const db = serviceClient();
  if (!db) throw new Error("数据库未连接");

  const subtotal = lines.reduce((sum, l) => sum + effectivePrice(batch, l.variant, l.flavourId) * l.quantity, 0);
  const total = totalCents ?? subtotal;
  const prefix = orderNoPrefix(batch);
  const now = new Date().toISOString();

  // 撞号重试，和网站下单同一个做法
  let orderNo = await nextOrderNo(db, prefix);
  let orderId: string | null = null;
  for (let attempt = 0; attempt < 10 && !orderId; attempt++) {
    const res = await db.from("orders").insert({
      order_no: orderNo,
      batch_id: batch.id,
      slot_id: slotId,
      profile_id: profileId,
      contact_name: contact.name,
      contact_phone: contact.phone,
      contact_email: contact.email,
      wechat_id: contact.wechatId || null,
      gift_message: contact.giftMessage || null,
      status: "paid",
      channel,
      subtotal_cents: subtotal,
      total_cents: total,
      discount_cents: Math.max(subtotal - total, 0),
      payment_method: paymentMethod,
      paid_at: now,
      expires_at: null,
      admin_note: adminNote,
      locale: "zh",
    }).select("id").single();
    if (!res.error) { orderId = res.data.id; break; }
    if (res.error.code !== "23505") throw new Error(res.error.message);
    await new Promise((r) => setTimeout(r, 20 + Math.random() * 120));
    orderNo = await nextOrderNo(db, prefix);
  }
  if (!orderId) throw new Error("could not allocate an order number");

  const { error: itemErr } = await db.from("order_items").insert(
    lines.map((l) => ({
      order_id: orderId,
      variant_id: l.variant.id,
      flavour_id: l.flavourId,
      quantity: l.quantity,
      unit_price_cents: effectivePrice(batch, l.variant, l.flavourId),
      variant_name_zh: l.variant.name_zh,
      variant_name_en: l.variant.name_en,
      cookie_count: l.variant.cookie_count,
      ...(l.mixSplit ? { mix_split: l.mixSplit } : {}),
    }))
  );
  if (itemErr) {
    // 没有明细的已付款单会让产能和烘焙清单都算错，直接删掉，让店主重新提交
    await db.from("orders").delete().eq("id", orderId);
    throw new Error(itemErr.message);
  }

  return { orderNo, orderId, subtotal, total };
}

/** 幂等闸门：同一个支付事件只处理一次 */
async function claimEvent(id: string, type: string): Promise<boolean> {
  const db = serviceClient();
  if (!db) return true;
  const { error } = await db.from("payment_events").insert({ id, type });
  if (!error) return true;
  if (error.code === "23505") return false;   // 已处理过
  throw new Error(error.message);
}

/** 认领失败后放回去，Stripe 重推时才会真的重试 */
async function unclaimEvent(id: string): Promise<void> {
  const db = serviceClient();
  if (!db) return;
  await db.from("payment_events").delete().eq("id", id);
}

/** 付款成功。只把仍在 pending 的订单推到 paid，避免覆盖已处理的单 */
export async function markOrderPaid(args: {
  orderNo: string;
  method: string;
  eventId: string;
  paymentRef?: string | null;
  paymentIntentRef?: string | null;
  totalCents?: number | null;
  /** Stripe 实际收的手续费（分）。拿不到就不写，月报会按费率估算 */
  feeCents?: number | null;
  contact?: Partial<Contact>;
  /** 收据用哪种语言发。不传按中文 */
  locale?: Locale;
  /**
   * 钱已经真的收到了（Stripe webhook）。这时哪怕订单已经被标成过期/取消，
   * 也要认这笔付款 —— 收了钱却没有订单，比多卖一盒严重得多。
   */
  moneyReceived?: boolean;
  /** 给店主的付款通知里附带的说明，比如「自动确认：金额 + 备注 001」和转账人 */
  notice?: { note?: string; sender?: string | null };
}): Promise<{ ok: boolean; alreadyDone?: boolean; orderId?: string; late?: boolean }> {
  const {
    orderNo, method, eventId, paymentRef = null, paymentIntentRef = null,
    totalCents = null, feeCents = null, contact, locale = "zh", moneyReceived = false, notice,
  } = args;

  if (!(await claimEvent(eventId, "payment.succeeded"))) return { ok: true, alreadyDone: true };

  const db = serviceClient();
  if (!db) return { ok: true };

  try {
    const patch: Record<string, unknown> = {
      status: "paid",
      paid_at: new Date().toISOString(),
      payment_method: method,
      payment_ref: paymentRef,
      payment_intent_ref: paymentIntentRef,
      expires_at: null,          // 已付款，不再受锁定过期影响
    };
    if (totalCents != null) patch.total_cents = totalCents;
    if (feeCents != null) patch.fee_cents = feeCents;
    if (contact?.name) patch.contact_name = contact.name;
    if (contact?.phone) patch.contact_phone = contact.phone;
    if (contact?.email) patch.contact_email = contact.email;

    let { data, error } = await db.from("orders")
      .update(patch).eq("order_no", orderNo).eq("status", "pending").select("id");
    if (error) throw new Error(error.message);

    let late = false;
    if (!data?.length && moneyReceived) {
      // 名额已释放但钱到账了：把单救回来，并在日志里留痕，店主需要知道这一单可能超出产能
      ({ data, error } = await db.from("orders")
        .update(patch).eq("order_no", orderNo).in("status", ["expired", "cancelled"]).select("id"));
      if (error) throw new Error(error.message);
      if (data?.length) {
        late = true;
        console.error("[orders] 已释放的订单收到了付款，已恢复为 paid，请核对产能", orderNo);
      }
    }
    if (!data?.length) {
      if (moneyReceived) console.error("[orders] 收到付款但找不到可更新的订单", orderNo, eventId);
      return { ok: true, alreadyDone: true };
    }

    await sendReceipt(data[0].id, locale).catch((e) => console.error("[receipt] failed", e));
    // 店主的付款通知（Telegram / 邮件）。所有付款渠道都走这里，所以只在这一处发
    await notifyPaid(data[0].id, { ...notice, late }).catch((e) => console.error("[notify] paid failed", e));
    return { ok: true, orderId: data[0].id, late };
  } catch (e) {
    // 之前是先认领事件再干活：中途出错返回 500，Stripe 重推时却被幂等闸门当成
    // 「已处理」直接放过，这一单就永远停在 pending。失败了要把认领撤掉
    await unclaimEvent(eventId).catch(() => {});
    throw e;
  }
}

/** 付款失败或超时：释放名额，并把用掉的券还回去 */
export async function releaseOrderHold(
  orderNo: string, status: "expired" | "cancelled" = "expired"
): Promise<boolean> {
  const db = serviceClient();
  if (!db) return false;
  const { data, error } = await db.from("orders")
    .update({ status, expires_at: null })
    .eq("order_no", orderNo).eq("status", "pending")   // 只动仍在 pending 的
    .select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) return false;

  // 需要 010_coupon_release 迁移。没跑迁移时只是券不归还，不影响释放名额
  const { error: rpcErr } = await db.rpc("coupon_release", { p_order_id: data[0].id });
  if (rpcErr) console.error("[coupon] 归还失败（是否已执行 010_coupon_release.sql？）", orderNo, rpcErr.message);
  return true;
}

/**
 * 顾客回到下单页重新下单时，把他在这一期还挂着的未付款单全部撤掉。
 *
 * 不撤的话：顾客从 Stripe 结账页点返回想改个数量，原来那单还占着名额 30 分钟。
 * 再下一单就占了双份；如果他占的正好是最后几盒，回来看到的直接是「已售罄」。
 */
export async function cancelOpenOrdersFor(profileId: string, batchId: string): Promise<number> {
  const db = serviceClient();
  if (!db) return 0;
  const { data } = await db.from("orders")
    .select("order_no, payment_ref")
    .eq("profile_id", profileId).eq("batch_id", batchId).eq("status", "pending");

  let released = 0;
  const s = stripe();
  for (const o of data ?? []) {
    if (s && typeof o.payment_ref === "string" && o.payment_ref.startsWith("cs_")) {
      try {
        // 让结账页失效，顾客在另一个标签页也没法再为这张旧单付款
        await s.checkout.sessions.expire(o.payment_ref);
      } catch {
        // 失效不了通常意味着已经付完、webhook 还在路上。这张单不能撤
        continue;
      }
    }
    if (await releaseOrderHold(o.order_no, "cancelled")) released++;
  }
  return released;
}

/**
 * 退款。charge.refunded 只带 payment_intent，而 payment_ref 存的是
 * Checkout Session id（cs_…），两者不是一回事——按 payment_ref 匹配
 * 永远查不到单。所以付款时把 payment_intent 单独记进 payment_intent_ref。
 */
export async function markOrderRefunded(paymentIntentRef: string): Promise<void> {
  const db = serviceClient();
  if (!db) return;
  const { data, error } = await db.from("orders")
    .update({ status: "refunded" })
    .eq("payment_intent_ref", paymentIntentRef).select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) {
    // 查不到单说明数据对不上，要能在日志里看见，而不是静默跳过
    console.error("[refund] 找不到对应订单", paymentIntentRef);
  }
}

/** 按订单号取单，供支付页和成功页用 */
export async function getOrderByNo(orderNo: string) {
  const db = serviceClient();
  if (!db) return null;
  const { data } = await db.from("orders")
    .select(`*, ${ITEMS_WITH_FLAVOUR}, batches(*), pickup_slots(*)`)
    .eq("order_no", orderNo).maybeSingle();
  return data;
}
