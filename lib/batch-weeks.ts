import { shopParts } from "./time";

/**
 * 每周批次的固定节奏（店铺时间）：
 *   周六 0:00 开单 → 周五 15:00 截单 → 同一个周五 17:00 起自取，每半小时一个时段。
 * 后台新建批次只要选「哪一周」，其余按这里自动填好；表单里仍然可以改。
 */
export const WEEK_RULE = {
  opensHour: 0,          // 周六 0 点
  closesHour: 15,        // 周五下午 3 点
  slotStartHour: 17,     // 周五下午 5 点起自取
  slotMinutes: 30,
  slotCount: 6,          // 17:00–20:00
  slotMaxOrders: 6,
} as const;

export type WeekOption = {
  /** 那一周周五的日期 yyyy-mm-dd（取货日），也用作选项的 key */
  friday: string;
  saturday: string;
  opensAt: string;   // datetime-local 格式，店铺时间
  closesAt: string;
  label: string;     // 12月12日 周六 – 12月18日 周五
  nameZh: string;
  nameEn: string;
};

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const z = (n: number) => String(n).padStart(2, "0");

/** 墙上日期加减天数（用 UTC 算，避开夏令时） */
function addDays(y: number, m: number, d: number, days: number) {
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/**
 * 接下来可以建的几周。第一周 = 截单时间（周五 15:00）还没过的最近那一周。
 */
export function upcomingWeeks(count = 10, now: Date = new Date()): WeekOption[] {
  const p = shopParts(now);
  // 到这周五还有几天；今天就是周五且过了截单点，算下一周
  let toFri = (5 - p.weekday + 7) % 7;
  if (toFri === 0 && p.hour >= WEEK_RULE.closesHour) toFri = 7;
  const firstFri = addDays(p.year, p.month, p.day, toFri);

  return Array.from({ length: count }, (_, i) => {
    const fri = addDays(firstFri.y, firstFri.m, firstFri.d, i * 7);
    const sat = addDays(fri.y, fri.m, fri.d, -6);
    const friday = `${fri.y}-${z(fri.m)}-${z(fri.d)}`;
    const saturday = `${sat.y}-${z(sat.m)}-${z(sat.d)}`;
    return {
      friday, saturday,
      opensAt: `${saturday}T${z(WEEK_RULE.opensHour)}:00`,
      closesAt: `${friday}T${z(WEEK_RULE.closesHour)}:00`,
      label: `${sat.m}月${sat.d}日 周六 – ${fri.m}月${fri.d}日 周五`,
      nameZh: `${sat.m}月${sat.d}日–${fri.m}月${fri.d}日`,
      nameEn: `Week of ${MON[sat.m - 1]} ${sat.d}`,
    };
  });
}

/** 一个批次的取货周五（按截单时间所在的店铺日期），用来标「这一周已经有批次了」 */
export function batchFriday(closesAt: string): string {
  const p = shopParts(closesAt);
  return `${p.year}-${z(p.month)}-${z(p.day)}`;
}
