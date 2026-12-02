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
