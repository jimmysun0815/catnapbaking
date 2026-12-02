import type { Locale } from "./types";

/**
 * 店铺时间 = 太平洋时间，固定 UTC−7。
 *
 * BC 省从 2026 年 3 月 8 日起永久采用夏令时，11 月不再回拨。
 * 所以这里不用 Intl 的 timeZone: "America/Vancouver"，而是自己按固定偏移换算：
 *   - 各运行环境自带的时区库新旧不一。Node 21 带的还是旧规则，冬天会把
 *     温哥华算成 UTC−8，同一个时间戳服务端排成 14:00、浏览器排成 15:00，
 *     收据邮件里的取货时间就会早一小时；没更新系统的旧手机也一样
 *   - 服务端和浏览器排出来的字不同，React 会报 hydration 错误并整块重绘
 * 固定偏移在哪里跑结果都一样。
 *
 * 同理不能用不带时区的 toLocaleString / setHours：服务器（Vercel）在 UTC，
 * 「14 点」会被当成 UTC 14 点，也就是温哥华早上 7 点。
 */
export const SHOP_UTC_OFFSET_HOURS = -7;
const OFFSET_MS = SHOP_UTC_OFFSET_HOURS * 3600_000;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 一个时刻在店铺当地的年月日时分 */
export function shopParts(iso: string | Date) {
  // 把时刻平移到店铺时间后按 UTC 读数，读出来的就是店铺墙上的钟
  const d = new Date(new Date(iso).getTime() + OFFSET_MS);
  return {
    year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(),
    weekday: d.getUTCDay(), hour: d.getUTCHours(), minute: d.getUTCMinutes(),
  };
}

/**
 * 把后台填的「店铺当地时间」变成真实时刻。
 * 接受 "2026-12-13"、"2026-12-13T14:00"，都按店铺时间理解，和服务器在哪个时区无关。
 */
export function shopWallToDate(wall: string, addMinutes = 0): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(wall.trim());
  if (!m) return new Date(NaN);
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0));
  return new Date(utc - OFFSET_MS + addMinutes * 60_000);
}

/** 把真实时刻变回后台 datetime-local 输入框要的「店铺当地时间」字符串 */
export function toShopWall(iso: string | Date | null | undefined): string {
  if (!iso) return "";
  const p = shopParts(iso);
  const z = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${z(p.month)}-${z(p.day)}T${z(p.hour)}:${z(p.minute)}`;
}

/** 店铺当地的日历日，形如 2026-12-03。用来判断「是不是明天」 */
export function shopDateKey(iso: string | Date): string {
  const p = shopParts(iso);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function fmtDay(iso: string | Date, locale: Locale): string {
  const p = shopParts(iso);
  return locale === "zh"
    ? `${p.month}月${p.day}日 周${"日一二三四五六"[p.weekday]}`
    : `${WEEKDAYS[p.weekday]}, ${MONTHS[p.month - 1]} ${p.day}`;
}

export function fmtTime(iso: string | Date, locale: Locale): string {
  const p = shopParts(iso);
  const mm = String(p.minute).padStart(2, "0");
  if (locale === "zh") return `${String(p.hour).padStart(2, "0")}:${mm}`;
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${h12}:${mm} ${p.hour < 12 ? "AM" : "PM"}`;
}

/** 15:00–16:00 / 3:00–4:00 PM */
export function fmtTimeRange(start: string | Date, end: string | Date, locale: Locale): string {
  if (locale === "zh") return `${fmtTime(start, locale)}–${fmtTime(end, locale)}`;
  const a = fmtTime(start, locale), b = fmtTime(end, locale);
  // 同在上午或下午时只在末尾写一次 AM/PM
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)}–${b}` : `${a}–${b}`;
}

/** 12月3日 周四 15:00–16:00 */
export function fmtSlot(start: string | Date, end: string | Date, locale: Locale): string {
  return `${fmtDay(start, locale)} ${fmtTimeRange(start, end, locale)}`;
}

export function fmtDateTime(iso: string | Date, locale: Locale): string {
  return `${fmtDay(iso, locale)} ${fmtTime(iso, locale)}`;
}
