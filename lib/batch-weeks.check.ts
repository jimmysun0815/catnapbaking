/** 每周批次日期的自检。运行：npx tsx lib/batch-weeks.check.ts */
import assert from "node:assert/strict";
import { upcomingWeeks, batchFriday } from "./batch-weeks";
import { shopWallToDate } from "./time";

const at = (wall: string) => shopWallToDate(wall);   // 店铺时间
const first = (wall: string) => upcomingWeeks(3, at(wall))[0];

// 周二：本周五截单
const w = first("2026-12-08T10:00");
assert.equal(w.friday, "2026-12-11");
assert.equal(w.saturday, "2026-12-05");
assert.equal(w.opensAt, "2026-12-05T00:00");
assert.equal(w.closesAt, "2026-12-11T15:00");
assert.equal(w.nameZh, "12月5日–12月11日");
assert.equal(w.nameEn, "Week of Dec 5");

// 周五下午 2 点：还没截单，仍是本周
assert.equal(first("2026-12-11T14:59").friday, "2026-12-11");
// 周五下午 3 点之后：下一周
assert.equal(first("2026-12-11T15:00").friday, "2026-12-18");
// 周六：下周五
assert.equal(first("2026-12-12T00:30").friday, "2026-12-18");
assert.equal(first("2026-12-12T00:30").opensAt, "2026-12-12T00:00");

// 跨年
const ws = upcomingWeeks(4, at("2026-12-20T09:00"));
assert.deepEqual(ws.map((x) => x.friday), ["2026-12-25", "2027-01-01", "2027-01-08", "2027-01-15"]);
assert.equal(ws[1].label, "12月26日 周六 – 1月1日 周五");

// 夏令时切换那周（2027-03-14 起）：日期照样对
const dst = upcomingWeeks(2, at("2027-03-09T09:00"));
assert.deepEqual(dst.map((x) => x.friday), ["2027-03-12", "2027-03-19"]);

// 已有批次的识别：截单时间（真实时刻）→ 店铺日期
assert.equal(batchFriday(at("2026-12-11T15:00").toISOString()), "2026-12-11");

console.log("每周批次日期自检全部通过");
