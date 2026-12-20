import { fmtDateTime, fmtDay, fmtSlot, shopParts } from "./time";
import type { Locale } from "./types";

/**
 * 具体取货地点。只出现在给顾客的邮件里（订单确认、取货提醒），
 * 网站页面上只写大概区域，不公开门牌号。
 *
 * 周五在厨房取（PICKUP_DETAIL），周六、周日在 Richmond Centre 取（WEEKEND_PICKUP_DETAIL）。
 * 换地方了改这里，图在 public/brand/ 下，替换同名文件即可（保持 800×700）。
 */
export type PickupPlace = {
  address: string;
  /** 地址上面一行，说清楚在哪个门。没有就不写 */
  spot?: { zh: string; en: string };
  mapsUrl: string;
  photos: Array<{ src: string; zh: string; en: string }>;
};

const mapsUrl = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

const ADDRESS = "170-7771 Westminster Hwy, Richmond, BC V6X 3Y5";

export const PICKUP_DETAIL: PickupPlace = {
  address: ADDRESS,
  mapsUrl: mapsUrl(ADDRESS),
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

const WEEKEND_ADDRESS = "6551 Number 3 Rd Unit 1408, Richmond, BC V6Y 2B6";

export const WEEKEND_PICKUP_DETAIL: PickupPlace = {
  address: WEEKEND_ADDRESS,
  spot: {
    zh: "Richmond Centre 商场里 Sport Chek 朝 Park Rd 的门口",
    en: "Sport Chek in Richmond Centre — the door facing Park Rd",
  },
  mapsUrl: mapsUrl(`Sport Chek Richmond Centre, ${WEEKEND_ADDRESS}`),
  photos: [
    {
      src: "/brand/pickup-weekend-map.jpg",
      zh: "Sport Chek 在商场西南角，门朝 Park Rd",
      en: "Sport Chek is at the southwest corner of the mall, door facing Park Rd",
    },
    {
      src: "/brand/pickup-weekend-door.jpg",
      zh: "门口外面有个绿色头盔雕塑",
      en: "Look for the green helmet sculpture outside the door",
    },
  ],
};

/** 按取货时段选地点：周末在 Richmond Centre，其余在厨房 */
export function pickupPlace(startsAt: string): PickupPlace {
  return isWeChatDay(startsAt) ? WEEKEND_PICKUP_DETAIL : PICKUP_DETAIL;
}

// ---------------------------------------------------------------- 取货时间的显示
//
// 周五：后台设的时段照常显示钟点（如 17:00–17:30）。
// 周六、周日：每天一个时段，只写日期，具体几点微信约。时段里存的钟点只用来排序和发提醒。
// 另外永远有一个「之后联系约时间」（不占时段）。

/** 周六、周日的时段不给顾客看钟点，具体时间微信约 */
export function isWeChatDay(startsAt: string): boolean {
  const wd = shopParts(startsAt).weekday;
  return wd === 0 || wd === 6;
}

/** 下单页「之后再约」那一项的值。存进数据库是 slot_id = null */
export const PICKUP_LATER = "later";

/** 最早什么时候能取。批次没有时段时的兜底说法 */
export const PICKUP_EARLIEST = {
  zh: "自取时间不早于周五 17:00",
  en: "Pickup is no earlier than Friday 5 PM",
};

/**
 * 「自取时间不早于 12月22日 周二 18:00」：按这一批最早的时段写。
 * 平常每周是周五 17:00；圣诞这种特殊批次取货日不在周五，写死的话会和时段对不上。
 */
export function pickupEarliest(slotStarts: string[], locale: Locale): string {
  if (slotStarts.length === 0) return PICKUP_EARLIEST[locale];
  const first = [...slotStarts].sort()[0];
  return locale === "zh"
    ? `自取时间不早于 ${fmtDateTime(first, locale)}`
    : `Pickup is no earlier than ${fmtDateTime(first, locale)}`;
}

/** 周末取货日下面那一行 */
export const PICKUP_TIME_BY_WECHAT = {
  zh: "具体时间微信联系",
  en: "Exact time arranged on WeChat",
};

export const PICKUP_LATER_LABEL = {
  zh: "之后联系约自取时间",
  en: "Arrange a pickup time later",
};

/** 订单上的取货时间，给顾客看的。周五写钟点，周末只写日期，没选的写「之后联系」 */
export function fmtPickup(
  slot: { starts_at: string; ends_at: string } | null | undefined, locale: Locale
): string {
  const zh = locale === "zh";
  if (!slot) return zh ? `${PICKUP_LATER_LABEL.zh}（微信联系）` : `${PICKUP_LATER_LABEL.en} (via WeChat)`;
  if (!isWeChatDay(slot.starts_at)) return fmtSlot(slot.starts_at, slot.ends_at, locale);
  return `${fmtDay(slot.starts_at, locale)} · ${zh ? PICKUP_TIME_BY_WECHAT.zh : PICKUP_TIME_BY_WECHAT.en}`;
}
