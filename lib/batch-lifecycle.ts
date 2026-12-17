import { shopDateKey } from "./time";

/** 最后一个取货日过去几天后自动把批次标成「已完成」。和服务条款「未取货保留两天」一致 */
export const AUTO_COMPLETE_AFTER_DAYS = 2;

/** "2026-12-27" → 那一天的序号（天）。只用来算两个店铺日期差几天 */
function dayNo(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/**
 * 这一批的最后取货日（店铺日期 YYYY-MM-DD）。
 * 取所有时段里最晚的那天（周五钟点档 + 周六、周日按天的档）；
 * 一个时段都没有的，退回截单日。
 */
export function lastPickupDay(slotStarts: string[], closesAt: string): string {
  const keys = slotStarts.length ? slotStarts.map((s) => shopDateKey(s)) : [shopDateKey(closesAt)];
  return keys.sort().at(-1)!;
}

/**
 * 是否该自动结束：今天（店铺时间）已经是最后取货日之后第 2 天或更晚。
 * 例：最后取货日周日 12/27 → 周二 12/29 起自动结束。
 */
export function dueForCompletion(lastPickup: string, now: Date = new Date()): boolean {
  return dayNo(shopDateKey(now)) - dayNo(lastPickup) >= AUTO_COMPLETE_AFTER_DAYS;
}
