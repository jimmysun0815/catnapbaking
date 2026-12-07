import { CONTACT_EMAIL } from "./contact-email";
import { shortOrderNo } from "./order-label";

/**
 * Interac e-Transfer 收款与自动对账。
 *
 * 流程：
 *   顾客选 e-Transfer → 订单「待付款」占住名额，应付金额减 1–99 分成为「专属金额」
 *   → 顾客转账，备注写订单号最后三位
 *   → Autodeposit 直接入账，Interac 往收款邮箱发到账通知
 *   → 定时任务读邮箱（lib/gmail.ts），金额 + 三位数都对上就自动确认，否则进后台人工核对
 *
 * 名额到期后释放：库存只数「还没过期的待付款单」。过期后钱才到也能认领，订单会被救回来。
 */

/** 转到哪个邮箱。必须是在银行开了 Autodeposit 的那个 */
export const ETRANSFER_EMAIL = CONTACT_EMAIL;

/** 顾客转账时银行显示的收款人，让他们确认没转错 */
export const ETRANSFER_PAYEE = "Cat Nap Baking Ltd.";

/** 待付款最多保留多久 */
export const ETRANSFER_HOLD_HOURS = 12;
const MIN_HOLD_HOURS = 2;

/** 过期多少天内的单，金额仍然算「被占用」，也仍然能认领迟到的钱 */
export const LATE_PAYMENT_DAYS = 3;

/**
 * 待付款保留到什么时候：下单后 12 小时，但不晚于截单时间；
 * 离截单不到 2 小时下单的，给满 2 小时。
 */
export function etransferDeadline(closesAt: string, now = Date.now()): Date {
  const hold = now + ETRANSFER_HOLD_HOURS * 3600_000;
  const close = new Date(closesAt).getTime();
  const floor = now + MIN_HOLD_HOURS * 3600_000;
  return new Date(Math.max(Math.min(hold, close), floor));
}

/** 顾客要写在备注里的：订单号最后三位 */
export function etransferMemo(orderNo: string): string {
  return shortOrderNo(orderNo);
}

/**
 * 专属金额：在应付金额上减 1–99 分，取还没被占用的最小减额。
 * taken = 正在占用的专属金额（待付款的 e-Transfer 单 + 最近过期的）。
 * 1–99 分全被占了（同一价位同时有上百张待付款单）才返回 null，调用方退回原价。
 */
export function pickUniqueAmount(payable: number, taken: Iterable<number>): { amount: number; off: number } | null {
  const used = new Set(taken);
  const maxOff = Math.min(99, payable - 1);
  for (let off = 1; off <= maxOff; off++) {
    if (!used.has(payable - off)) return { amount: payable - off, off };
  }
  return null;
}

// ---------------------------------------------------------------- 对账

/**
 * 备注里有没有这张单的号。顾客可能写「001」「#001」「订单001」「CN-261206-001」「CN261206001」，
 * 规则：备注里某一串数字正好等于短号，或者是以短号结尾的长数字串（完整订单号连写）。
 * 一两位数（比如只写了「1」）不算：太容易撞。
 */
export function memoHasOrderNo(message: string | null | undefined, shortNo: string): boolean {
  if (!message) return false;
  return (message.match(/\d+/g) ?? []).some((run) =>
    run === shortNo || (run.length > shortNo.length && run.length >= 6 && run.endsWith(shortNo)));
}

/** 备注里有没有任何像订单号的数字（三位及以上） */
const memoHasDigits = (message: string | null | undefined) => /\d{3,}/.test(message ?? "");

export type MatchCandidate = {
  id: string;
  order_no: string;
  status: string;
  etransfer_amount_cents: number | null;
  etransfer_cents_off: number;
  total_cents: number;
};

export type MatchResult =
  | { kind: "auto"; order: MatchCandidate; note: string }
  | { kind: "review"; suggested: MatchCandidate | null; note: string }
  /** 和任何待付款订单都没关系（别的汇款）：静默记下，不提醒 */
  | { kind: "none"; note: string };

/** 只凭备注认订单时，金额要和应付差不多：差 $10 以内或 20% 以内 */
function closeEnough(amount: number, want: number): boolean {
  return Math.abs(amount - want) <= Math.max(1000, Math.round(want * 0.2));
}

/**
 * 一笔到账对哪张单。规则（店主定的）：
 *   专属金额 + 备注里的三位数都对上 → 自动确认
 *   其他情况一律进后台人工核对，能猜到是哪张的给出建议
 *
 * candidates = 可以收这笔钱的 e-Transfer 单：待付款的，加上最近 3 天内过期/取消的
 */
export function matchReceipt(
  receipt: { amount_cents: number | null; message: string | null },
  candidates: MatchCandidate[],
): MatchResult {
  const amount = receipt.amount_cents;
  if (amount == null) return { kind: "none", note: "邮件里没读到金额" };

  const byAmount = candidates.filter((c) => c.etransfer_amount_cents === amount);

  if (byAmount.length === 1) {
    const o = byAmount[0];
    const no = shortOrderNo(o.order_no);
    if (memoHasOrderNo(receipt.message, no)) {
      return { kind: "auto", order: o, note: `金额 + 备注 ${no}` };
    }
    return {
      kind: "review", suggested: o,
      note: memoHasDigits(receipt.message)
        ? `金额对上 ${no}，但备注写的是「${receipt.message}」`
        : `金额对上 ${no}，但没写订单号`,
    };
  }
  if (byAmount.length > 1) {
    // 理论上不会发生（专属金额互不相同），出现了说明并发撞号，交给人看
    const hit = byAmount.find((c) => memoHasOrderNo(receipt.message, shortOrderNo(c.order_no))) ?? null;
    return { kind: "review", suggested: hit, note: `有 ${byAmount.length} 张单是这个金额` };
  }

  // 金额对不上任何专属金额：可能转了原价、少转、多转
  // 备注里有订单号，而且金额差不多（防止电话号码之类碰巧带上三位数）
  const byDigits = candidates.filter((c) => memoHasOrderNo(receipt.message, shortOrderNo(c.order_no))
    && closeEnough(amount, c.etransfer_amount_cents ?? c.total_cents));
  // 转了没减零头的原价
  const original = candidates.filter((c) =>
    c.etransfer_amount_cents != null && c.etransfer_amount_cents + c.etransfer_cents_off === amount);
  const guess = byDigits.length === 1 ? byDigits[0] : original.length === 1 ? original[0] : null;
  const fmt = (c: number) => `$${(c / 100).toFixed(2)}`;
  if (guess) {
    const want = guess.etransfer_amount_cents ?? guess.total_cents;
    return {
      kind: "review", suggested: guess,
      note: `金额 ${fmt(amount)} 和订单 ${shortOrderNo(guess.order_no)} 应付的 ${fmt(want)} 不一致`,
    };
  }
  if (byDigits.length > 1 || original.length > 1) {
    return { kind: "review", suggested: null, note: `金额 ${fmt(amount)} 可能对应好几张单，需要人工看` };
  }
  return { kind: "none", note: `金额 ${fmt(amount)} 和备注都对不上待付款订单，当作其他汇款` };
}
