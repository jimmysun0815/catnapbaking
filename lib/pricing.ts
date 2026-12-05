import type { Batch, Variant } from "./types";

/**
 * 价格规则，全站只有这一处。前台展示、结账计价、Stripe 金额都从这里取，
 * 不会出现页面上写着打折、结账却按原价收的情况。
 *
 * 优先级：批次专属价 > 生效中的促销价 > 常规价。口味另有价的，按差额平移（见 effectivePrice）。
 * 优惠码不在这里：它作用在这里算出的金额之上（先打折，再用码）。
 */

/** 促销现在是否生效 */
export function saleActive(v: Variant, now = Date.now()): boolean {
  if (v.sale_price_cents == null) return false;
  // 促销价不比常规价低就不算促销，免得前台划线价比现价还便宜
  if (v.sale_price_cents >= v.price_cents) return false;
  if (v.sale_starts_at && new Date(v.sale_starts_at).getTime() > now) return false;
  if (v.sale_ends_at && new Date(v.sale_ends_at).getTime() <= now) return false;
  return true;
}

/** 这个口味在这个规格下的常规价：后台按口味定了价就用它，没定就用规格的常规价 */
export function regularPrice(variant: Variant, flavourId: string | null = null): number {
  const own = flavourId ? variant.flavour_prices?.[flavourId] : undefined;
  return own ?? variant.price_cents;
}

/**
 * 顾客实际要付的单价（分）。
 *
 * 批次价和促销价是按规格设的。口味另有价时按「差额平移」：
 * 规格常规价 $46、促销 $40（便宜 $6），抹茶定价 $50 → 抹茶卖 $44。
 * 这样一次促销对所有口味便宜同样多，不用每个口味各设一遍。
 */
export function effectivePrice(
  batch: Batch | null, variant: Variant, flavourId: string | null = null, now = Date.now(),
): number {
  const batchPrice = batch?.prices?.[variant.id];
  const variantPrice = batchPrice != null
    ? batchPrice
    : saleActive(variant, now) ? variant.sale_price_cents! : variant.price_cents;
  const off = variant.price_cents - variantPrice;
  return Math.max(0, regularPrice(variant, flavourId) - off);
}

export type PriceInfo = {
  /** 实付单价 */
  price: number;
  /** 划线原价。没打折时为 null */
  original: number | null;
  /** 省了百分之几，四舍五入到整数。没打折时为 0 */
  percentOff: number;
};

export function priceInfo(
  batch: Batch | null, variant: Variant, flavourId: string | null = null, now = Date.now(),
): PriceInfo {
  const price = effectivePrice(batch, variant, flavourId, now);
  const regular = regularPrice(variant, flavourId);
  if (price >= regular || regular <= 0) {
    return { price, original: null, percentOff: 0 };
  }
  return {
    price,
    original: regular,
    percentOff: Math.round((1 - price / regular) * 100),
  };
}

/** 促销的状态，后台列表用 */
export function saleStatus(v: Variant, now = Date.now()): "none" | "scheduled" | "active" | "ended" {
  if (v.sale_price_cents == null) return "none";
  if (v.sale_starts_at && new Date(v.sale_starts_at).getTime() > now) return "scheduled";
  if (v.sale_ends_at && new Date(v.sale_ends_at).getTime() <= now) return "ended";
  return "active";
}
