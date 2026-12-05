import { serviceClient, isConfigured } from "./supabase";
import { BATCHES, FLAVOURS, ORDERS, PRODUCTS } from "./seed";
import type { Batch, Flavour, Order, Product, Variant } from "./types";
import { ITEMS_WITH_FLAVOUR } from "./order-label";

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

/** 当前开放的批次；没有开放批次时返回 null */
export async function getCurrentBatch(): Promise<Batch | null> {
  const db = serviceClient();
  if (!db) return BATCHES.find((b) => b.status === "open") ?? null;

  const { data: batch } = await db
    .from("batches").select("*").eq("status", "open")
    .order("opens_at", { ascending: false }).limit(1).maybeSingle();
  if (!batch) return null;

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
