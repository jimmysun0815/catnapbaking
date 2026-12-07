/**
 * e-Transfer 解析和对账规则的自检。运行：npx tsx lib/etransfer.check.ts
 * 样本按 2026-12-06 那笔 $3 测试转账的通知邮件还原。
 */
import assert from "node:assert/strict";
import { parseDeposit, htmlToText } from "./gmail";
import { matchReceipt, memoHasOrderNo, pickUniqueAmount, etransferDeadline } from "./etransfer";

const html = `<html><head><style>.x{}</style></head><body>
<div>Hi CAT NAP BAKING LTD.,</div><h1>Funds Deposited!</h1><div>$3.00</div>
<p>Your funds have been automatically deposited into your account at <b>BMO Bank of Montreal</b>.</p>
<table><tr><td>Transfer Details</td></tr>
<tr><td>Message:<br>Test cn-261206-001</td></tr>
<tr><td>Date:<br>Dec 6, 2026</td><td>Reference Number:<br>C1AehKhg7eEX</td></tr>
<tr><td>Sent From:<br>ZHEMING SUN</td><td>Amount:<br>&#36;3.00 (CAD)</td></tr></table></body></html>`;
const p = parseDeposit(htmlToText(html));
assert.deepEqual(p, {
  isDeposit: true, amountCents: 300, sender: "ZHEMING SUN", message: "Test cn-261206-001",
  reference: "C1AehKhg7eEX", sentOn: "Dec 6, 2026",
});

// 没写备注
const p2 = parseDeposit(htmlToText(html.replace(/<tr><td>Message:<br>Test cn-261206-001<\/td><\/tr>/, "")));
assert.equal(p2.message, null);
assert.equal(p2.amountCents, 300);
// 千分位
assert.equal(parseDeposit("Funds Deposited!\nAmount:\n$1,046.97 (CAD)\nReference Number:\nCA1b2c3d").amountCents, 104697);

// 备注识别
for (const m of ["001", "#001", "订单001", "CN-261206-001", "cn261206001", "Test cn-261206-001", "order 001 thanks"]) {
  assert.ok(memoHasOrderNo(m, "001"), m);
}
for (const m of ["1", "01", "002", "", null, "1001"]) assert.ok(!memoHasOrderNo(m, "001"), String(m));

// 专属金额
assert.deepEqual(pickUniqueAmount(4600, []), { amount: 4599, off: 1 });
assert.deepEqual(pickUniqueAmount(4600, [4599, 4598]), { amount: 4597, off: 3 });
assert.equal(pickUniqueAmount(100, Array.from({ length: 99 }, (_, i) => 99 - i)), null);

// 截止时间
const now = Date.parse("2026-12-10T12:00:00Z");
assert.equal(etransferDeadline("2026-12-12T00:00:00Z", now).toISOString(), "2026-12-11T00:00:00.000Z");
assert.equal(etransferDeadline("2026-12-10T15:00:00Z", now).toISOString(), "2026-12-10T15:00:00.000Z");
assert.equal(etransferDeadline("2026-12-10T12:30:00Z", now).toISOString(), "2026-12-10T14:00:00.000Z");

// 对账
const c = (no: string, amt: number, status = "pending") => ({
  id: no, order_no: `CN-261206-${no}`, status,
  etransfer_amount_cents: amt, etransfer_cents_off: 4600 - amt, total_cents: amt,
});
const cands = [c("001", 4599), c("002", 4598), c("003", 4597, "expired")];
let r = matchReceipt({ amount_cents: 4599, message: "001" }, cands);
assert.equal(r.kind === "auto" && r.order.id, "001");
r = matchReceipt({ amount_cents: 4597, message: "CN-261206-003" }, cands);
assert.equal(r.kind === "auto" && r.order.id, "003");                  // 过期的也能认领
r = matchReceipt({ amount_cents: 4599, message: null }, cands);
assert.equal(r.kind, "review"); assert.equal(r.suggested?.id, "001");   // 没写备注 → 人工
r = matchReceipt({ amount_cents: 4599, message: "002" }, cands);
assert.equal(r.kind, "review"); assert.equal(r.suggested?.id, "001");   // 备注写错 → 人工
r = matchReceipt({ amount_cents: 4600, message: "002" }, cands);
assert.equal(r.kind, "review"); assert.equal(r.suggested?.id, "002");   // 转了原价 → 按备注猜
r = matchReceipt({ amount_cents: 1234, message: "hi" }, cands);
assert.equal(r.kind, "none");                                           // 别的汇款 → 不提醒
r = matchReceipt({ amount_cents: 100000, message: "rent 6045551001" }, cands);
assert.equal(r.kind, "none");                                           // 备注碰巧带 001，但金额差太多 → 不算
r = matchReceipt({ amount_cents: 4500, message: "001" }, cands);
assert.equal(r.kind, "review"); assert.equal(r.suggested?.id, "001");   // 备注对、金额差一点 → 人工
r = matchReceipt({ amount_cents: 4599, message: "001" }, []);
assert.equal(r.kind, "none");                                           // 没有待付款订单 → 一律不管

console.log("e-Transfer 自检全部通过");
