import { serviceClient, isConfigured } from "./supabase";
import { BATCHES, FLAVOURS, ORDERS, PRODUCTS } from "./seed";
import type { Batch, Flavour, Order, Product, Variant } from "./types";
import { ITEMS_WITH_FLAVOUR } from "./order-label";
import { batchCode, batchParam } from "./batch-link";

/**
 * 数据访问层。配了 Supabase 就走数据库，否则走演示数据。
 * 页面只调这里，切换数据源不用改页面。
 */

export const usingDemoData = !isConfigured;

/**
 * 按口味定的价，variant_id -> { flavour_id -> price_cents }。
 * 迁移 015 没执行时表不存在，查询出错就当没有，网站照旧按规格统一定价
 */
async function flavourPrices(db: NonNullable<ReturnType<typeof serviceClient>>) {
  const { data, error } = await db.from("variant_flavour_prices").select("variant_id, flavour_id, price_cents");
  const map = new Map<string, Record<string, number>>();
  if (error || !data) return map;
  for (const r of data) {
    map.set(r.variant_id, { ...(map.get(r.variant_id) ?? {}), [r.flavour_id]: r.price_cents });
  }
  return map;
}

export async function getProducts(): Promise<Product[]> {
  const db = serviceClient();
  if (!db) return PRODUCTS;

  const { data: products } = await db
    .from("products").select("*").eq("active", true).order("sort_order");
  const { data: variants } = await db
    .from("variants").select("*").eq("active", true).order("sort_order");
  if (!products) return PRODUCTS;
  const fp = await flavourPrices(db);

  // 一个规格都没上架的商品不给前台：顾客看得到却买不了
  return (products.map((p) => ({
    ...p,
    variants: (variants ?? []).filter((v) => v.product_id === p.id)
      .map((v) => ({ ...v, flavour_prices: fp.get(v.id) ?? {} })) as Variant[],
  })) as Product[]).filter((p) => p.variants.length > 0);
}

export async function getFlavours(): Promise<Flavour[]> {
  const db = serviceClient();
  if (!db) return FLAVOURS;
  const { data } = await db
    .from("flavours").select("*").eq("active", true).order("sort_order");
  return (data as Flavour[]) ?? FLAVOURS;
}

/** 后台专用：连已下架的口味一起返回，否则下架后就没法再上架 */
export async function getFlavoursForAdmin(): Promise<Flavour[]> {
  const db = serviceClient();
  if (!db) return FLAVOURS;
  const { data } = await db.from("flavours").select("*").order("sort_order");
  return (data as Flavour[]) ?? FLAVOURS;
}

type Db = NonNullable<ReturnType<typeof serviceClient>>;
type BatchBase = Omit<Batch, "boxes_taken" | "boxes_held" | "slots" | "flavour_ids" | "prices">;

/**
 * 开放中的批次怎么排：
 *   主批次（「本周」）= 开放中、还没截单、截单最早的那一批。网站默认展示、默认下单都是它。
 *   本周这批一截单，下一批自动接上，不用手动切。
 *   全都过了截单时间（还没在后台关）时，退回截单最晚的那批，页面上会显示「已截单」。
 *   其余开放中、没截单的批次是「后面的批次」：可以提前预订，入口收在下单页的小按钮里。
 */
export function splitOpen<T extends { closes_at: string }>(rows: T[], now = Date.now()): { main: T | null; others: T[] } {
  const sorted = [...rows].sort((a, b) => Date.parse(a.closes_at) - Date.parse(b.closes_at));
  const live = sorted.filter((b) => Date.parse(b.closes_at) > now);
  const main = live[0] ?? sorted[sorted.length - 1] ?? null;
  return { main, others: live.filter((b) => b !== main) };
}

/** 开放中批次的基本信息（不含时段、产能），按截单时间从早到晚 */
async function openBatchRows(db: Db): Promise<BatchBase[]> {
  const { data } = await db.from("batches").select("*").eq("status", "open").order("closes_at");
  return (data ?? []) as BatchBase[];
}

/** 补上时段、口味、批次价和已占产能 */
async function withDetail(db: Db, batch: BatchBase): Promise<Batch> {
  const [{ data: slots }, { data: bf }, { data: bp }, { data: live }] = await Promise.all([
    db.from("pickup_slots").select("*").eq("batch_id", batch.id).order("starts_at"),
    db.from("batch_flavours").select("flavour_id").eq("batch_id", batch.id),
    db.from("batch_prices").select("variant_id, price_cents").eq("batch_id", batch.id),
    db.from("orders").select("slot_id, status, expires_at, order_items(quantity)")
      .eq("batch_id", batch.id)
      .in("status", ["paid", "packed", "picked_up", "no_show", "pending"]),
  ]);

  // 两个口径分开数：
  //   paid  已付款的。页面上的余量和「售罄」只看这个 —— 付满了才算卖完
  //   held  已付款 + 还在结账窗口内没付的。只用来卡超卖的硬上限（见 lib/orders.ts）
  // 结账中的人不计入售罄：他们可能不付，提前挂售罄会把真想买的人挡在外面
  const now = Date.now();
  let boxesPaid = 0, boxesHeld = 0;
  const slotPaid = new Map<string, number>();
  const slotHeld = new Map<string, number>();
  for (const row of live ?? []) {
    const pending = row.status === "pending";
    if (pending && !(row.expires_at && new Date(row.expires_at).getTime() > now)) continue;
    const boxes = ((row.order_items ?? []) as { quantity: number }[])
      .reduce((n, i) => n + i.quantity, 0);
    boxesHeld += boxes;
    if (!pending) boxesPaid += boxes;
    if (row.slot_id) {
      slotHeld.set(row.slot_id, (slotHeld.get(row.slot_id) ?? 0) + 1);
      if (!pending) slotPaid.set(row.slot_id, (slotPaid.get(row.slot_id) ?? 0) + 1);
    }
  }

  return {
    ...batch,
    boxes_taken: boxesPaid,
    boxes_held: boxesHeld,
    slots: (slots ?? []).map((s) => ({
      ...s, orders_taken: slotPaid.get(s.id) ?? 0, orders_held: slotHeld.get(s.id) ?? 0,
    })),
    flavour_ids: (bf ?? []).map((r) => r.flavour_id),
    prices: Object.fromEntries((bp ?? []).map((r) => [r.variant_id, r.price_cents])),
  } as Batch;
}

/**
 * 还要烤、还要取货的批次（开放中 + 已截单），按截单时间从早到晚。
 * 烘焙清单用：截单之后才烤，这时「本周」在前台已经换成下一批了，烘焙清单不能跟着跳。
 */
export async function getBakeableBatches(): Promise<BatchBase[]> {
  const db = serviceClient();
  if (!db) return [...BATCHES].sort((a, b) => Date.parse(a.closes_at) - Date.parse(b.closes_at));
  const { data } = await db.from("batches").select("*").in("status", ["open", "closed"]).order("closes_at");
  return (data ?? []) as BatchBase[];
}

/** 按 id 取一批（任何状态），带时段等详情 */
export async function getBatchById(id: string): Promise<Batch | null> {
  const db = serviceClient();
  if (!db) return BATCHES.find((b) => b.id === id) ?? null;
  const { data } = await db.from("batches").select("*").eq("id", id).maybeSingle();
  return data ? withDetail(db, data as BatchBase) : null;
}

/** 当前主批次（「本周」）；没有开放批次时返回 null */
export async function getCurrentBatch(): Promise<Batch | null> {
  const db = serviceClient();
  if (!db) return splitOpen(BATCHES.filter((b) => b.status === "open")).main;
  const { main } = splitOpen(await openBatchRows(db));
  return main ? withDetail(db, main) : null;
}

/** 主批次 + 可以提前预订的后面几批（都带详情），以及每批链接里用的参数 */
export async function getOpenBatches(): Promise<{ main: Batch | null; others: Batch[]; params: Record<string, string> }> {
  const db = serviceClient();
  const rows: BatchBase[] = db ? await openBatchRows(db) : BATCHES.filter((b) => b.status === "open");
  const { main, others } = splitOpen(rows);
  const params = Object.fromEntries(rows.map((b) => [b.id, batchParam(b, rows)]));
  if (!db) return { main: main as Batch | null, others: others as Batch[], params };
  const [m, ...o] = await Promise.all([main, ...others].filter(Boolean).map((b) => withDetail(db, b!)));
  return { main: main ? m : null, others: main ? o : [], params };
}

/**
 * 按链接参数（截单日代号 261219 或 uuid）找一批开放中的批次。
 * 找不到、或者那一批已经不开放了，返回 null。
 */
export async function getOpenBatch(param: string): Promise<Batch | null> {
  const key = param.trim();
  if (!key) return null;
  const db = serviceClient();
  const rows: BatchBase[] = db ? await openBatchRows(db) : BATCHES.filter((b) => b.status === "open");
  const hit = rows.find((b) => b.id === key) ?? rows.filter((b) => batchCode(b) === key).at(0) ?? null;
  if (!hit) return null;
  return db ? withDetail(db, hit) : (hit as Batch);
}

// 价格规则在 lib/pricing.ts（纯函数，前后端共用）。这里转出一份，老的引用不用改
export { effectivePrice } from "./pricing";

export async function getOrders(batchId?: string): Promise<Order[]> {
  const db = serviceClient();
  if (!db) return batchId ? ORDERS.filter((o) => o.batch_id === batchId) : ORDERS;

  let q = db.from("orders").select(`*, ${ITEMS_WITH_FLAVOUR}`).order("created_at", { ascending: false });
  if (batchId) q = q.eq("batch_id", batchId);
  const { data } = await q;
  return (data ?? []).map((o) => ({ ...o, items: o.order_items ?? [] })) as Order[];
}

/** 顾客自己的订单。未登录返回空数组，不泄露任何订单 */
export async function getOrdersForUser(profileId: string | null): Promise<Order[]> {
  const db = serviceClient();
  if (!db) return profileId ? [] : ORDERS.slice(0, 3);   // 演示模式给几条看效果
  if (!profileId) return [];

  const { data } = await db.from("orders")
    .select(`*, ${ITEMS_WITH_FLAVOUR}`)
    .eq("profile_id", profileId)
    .order("created_at", { ascending: false });
  return (data ?? []).map((o) => ({ ...o, items: o.order_items ?? [] })) as Order[];
}

/**
 * 后台专用：连已下架的商品和规格一起返回。
 * 前台的 getProducts() 会过滤 active=true，后台用它就看不见下架项、
 * 也就没法重新上架，所以单开一个。
 */
export async function getProductsForAdmin(): Promise<Product[]> {
  const db = serviceClient();
  if (!db) return PRODUCTS;

  const { data: products } = await db
    .from("products").select("*").order("sort_order");
  const { data: variants } = await db
    .from("variants").select("*").order("sort_order");
  if (!products) return PRODUCTS;
  const fp = await flavourPrices(db);

  return products.map((p) => ({
    ...p,
    variants: (variants ?? []).filter((v) => v.product_id === p.id)
      .map((v) => ({ ...v, flavour_prices: fp.get(v.id) ?? {} })) as Variant[],
  })) as Product[];
}
