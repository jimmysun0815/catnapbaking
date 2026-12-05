import { mixLabel } from "./mix";
import type { MixPart } from "./types";

/**
 * 订单里一行的叫法：「6 个装 · 桂花乌龙」。混装再写上配比：
 * 「12 个礼盒 · 混装（经典巧克力曲奇 6 块 + 抹茶白巧 6 块）」。
 * 收据、成功页、后台订单、我的订单都用这一个，写法不会各处不一样。
 */
type Labelled = {
  variant_name_zh: string; variant_name_en: string;
  flavours?: { name_zh: string; name_en: string } | null;
  mix_split?: MixPart[] | null;
};

export function itemLabel(item: Labelled, locale: "zh" | "en" = "zh"): string {
  const zh = locale === "zh";
  const flavour = item.flavours ? (zh ? item.flavours.name_zh : item.flavours.name_en) : "";
  const mix = item.mix_split?.length
    ? (zh ? `（${mixLabel(item.mix_split, "zh")}）` : ` (${mixLabel(item.mix_split, "en")})`)
    : "";
  return (zh ? item.variant_name_zh : item.variant_name_en) + (flavour ? ` · ${flavour}` : "") + mix;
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
