/**
 * 订单里一行的叫法：「6 个装 · 桂花乌龙」。
 * 收据、成功页、后台订单、我的订单都用这一个，写法不会各处不一样。
 */
type Labelled = {
  variant_name_zh: string; variant_name_en: string;
  flavours?: { name_zh: string; name_en: string } | null;
};

export function itemLabel(item: Labelled, locale: "zh" | "en" = "zh"): string {
  const zh = locale === "zh";
  const flavour = item.flavours ? (zh ? item.flavours.name_zh : item.flavours.name_en) : "";
  return (zh ? item.variant_name_zh : item.variant_name_en) + (flavour ? ` · ${flavour}` : "");
}

/** 查订单明细时统一用这段，把口味名一起带出来 */
export const ITEMS_WITH_FLAVOUR = "order_items(*, flavours(name_zh, name_en))";

/**
 * 订单号：CN-261211-001 = 批次截单日（店铺时间的年月日）+ 这一批里的顺序号。
 * 顾客只看后面的三位数，取货时报「001」就行；完整号留给后台和 Stripe 对账。
 * 旧格式（CN-2612-1782 这种随机号）原样返回，不硬截。
 */
export function shortOrderNo(orderNo: string): string {
  const m = /^CN-\d{6}-(\d{3,})$/.exec(orderNo);
  return m ? m[1] : orderNo;
}
