import { fmtDay } from "./time";
import type { Locale } from "./types";

/**
 * 具体取货地点。只出现在给顾客的邮件里（订单确认、取货提醒），
 * 网站页面上只写大概区域，不公开门牌号。
 *
 * 换地方了改这里，两张图在 public/brand/ 下，替换同名文件即可（保持 800×700）。
 */
const ADDRESS = "170-7771 Westminster Hwy, Richmond, BC V6X 3Y5";

export const PICKUP_DETAIL = {
  address: ADDRESS,
  mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ADDRESS)}`,
  photos: [
    {
      src: "/brand/pickup-aerial.jpg",
      zh: "从 Minoru Blvd 进入停车场，取货点在白框处",
      en: "Enter the lot from Minoru Blvd — pickup is in the white box",
    },
    {
      src: "/brand/pickup-entrance.jpg",
      zh: "取货门口（红框处）",
      en: "The pickup door (red box)",
    },
  ],
};

// ---------------------------------------------------------------- 取货日期的显示
//
// 取货按天选：周五、周六、周日每天一个选项，再加一个「之后联系约时间」。
// 具体几点不在网站上定，都在微信里约。时段里存的钟点只用来排序和发提醒，
// 网站和邮件上都不出现。

/** 下单页「之后再约」那一项的值。存进数据库是 slot_id = null */
export const PICKUP_LATER = "later";

/** 最早什么时候能取。顾客那边只写这一句，不写具体钟点 */
export const PICKUP_EARLIEST = {
  zh: "自取时间不早于周五 17:00",
  en: "Pickup is no earlier than Friday 5 PM",
};

/** 每个取货日下面那一行 */
export const PICKUP_TIME_BY_WECHAT = {
  zh: "具体时间微信联系",
  en: "Exact time arranged on WeChat",
};

export const PICKUP_LATER_LABEL = {
  zh: "之后联系约自取时间",
  en: "Arrange a pickup time later",
};

/** 订单上的取货时间，给顾客看的：只写哪一天，不写钟点 */
export function fmtPickup(
  slot: { starts_at: string } | null | undefined, locale: Locale
): string {
  const zh = locale === "zh";
  if (!slot) return zh ? `${PICKUP_LATER_LABEL.zh}（微信联系）` : `${PICKUP_LATER_LABEL.en} (via WeChat)`;
  return `${fmtDay(slot.starts_at, locale)} · ${zh ? PICKUP_TIME_BY_WECHAT.zh : PICKUP_TIME_BY_WECHAT.en}`;
}
