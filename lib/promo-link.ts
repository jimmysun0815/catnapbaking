/**
 * 优惠码链接。后台复制出来的链接长这样：https://catnapbaking.com/zh/order?code=XMAS20
 * middleware 看到 ?code= 就把码存进 cookie，下单页据此预填并显示折后价。
 */

export const PROMO_COOKIE = "catnap_promo";
/** 点过链接后几天内回来下单还带着这个码 */
export const PROMO_DAYS = 7;

export function promoLink(origin: string, code: string, locale: "zh" | "en" = "zh"): string {
  return `${origin.replace(/\/$/, "")}/${locale}/order?code=${encodeURIComponent(code)}`;
}

/** 下单页显示折扣要用到的券信息。只在券现在能用时才有 */
export type LinkedCoupon = {
  code: string;
  kind: "percent" | "amount";
  percentOff: number | null;
  amountOffCents: number | null;
  minSubtotalCents: number;
};

/** 一盒用了百分比券之后的价格。和数据库 coupon_discount 一样向下取整折扣 */
export function percentPrice(priceCents: number, percentOff: number): number {
  return priceCents - Math.floor((priceCents * percentOff) / 100);
}

/** 整单的预估折扣，和数据库算法一致；真正的数以结账时为准 */
export function estimateDiscount(c: LinkedCoupon, subtotalCents: number): number {
  if (subtotalCents <= 0 || subtotalCents < c.minSubtotalCents) return 0;
  const d = c.kind === "percent"
    ? Math.floor((subtotalCents * (c.percentOff ?? 0)) / 100)
    : c.amountOffCents ?? 0;
  return Math.min(d, subtotalCents);
}
