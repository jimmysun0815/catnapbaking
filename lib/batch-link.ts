import { shopParts } from "./time";
import type { Locale } from "./types";

/**
 * 批次的预订链接。
 *
 * 链接里用截单日 YYMMDD 当批次代号（和订单号前缀 CN-YYMMDD 一致），比 uuid 好认也好发。
 * 两个开放批次恰好同一天截单时代号会撞：这时链接退回用 uuid，两种写法下单页都认。
 */
export function batchCode(batch: { closes_at: string }): string {
  const p = shopParts(batch.closes_at);
  const z = (n: number) => String(n).padStart(2, "0");
  return `${String(p.year).slice(2)}${z(p.month)}${z(p.day)}`;
}

/** 链接参数：代号唯一就用代号，否则用 id */
export function batchParam(batch: { id: string; closes_at: string }, all: { id: string; closes_at: string }[]): string {
  const code = batchCode(batch);
  return all.filter((b) => batchCode(b) === code).length > 1 ? batch.id : code;
}

/** 下单页上某一批的地址（相对路径）。主批次不带参数 */
export function batchOrderPath(locale: Locale, param: string | null): string {
  return param ? `/${locale}/order?batch=${encodeURIComponent(param)}` : `/${locale}/order`;
}

/** 取货日期写法：「12月19日 周五」，跨几天写成「12月19日 周五 – 12月21日 周日」 */
export function pickupSpan(slots: { starts_at: string }[], locale: Locale, fmtDay: (iso: string, l: Locale) => string): string {
  if (!slots.length) return "";
  const days = [...new Set(slots.map((s) => fmtDay(s.starts_at, locale)))];
  return days.length > 1 ? `${days[0]} – ${days[days.length - 1]}` : days[0];
}

/** 还没到截单时间 */
export function beforeClose(batch: { closes_at: string }): boolean {
  return Date.parse(batch.closes_at) > Date.now();
}
