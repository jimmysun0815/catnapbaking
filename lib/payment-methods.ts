/**
 * 付款方式。前后端都能引用（纯数据，不依赖服务端模块）。
 */

/** 后台手动建单时可选的付款方式：现金、线下转账等不经过网站结账的 */
export const MANUAL_PAYMENT_METHODS = ["cash", "etransfer", "wechat_transfer", "other"] as const;
export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];

/**
 * 不经过 Stripe、没有刷卡手续费的付款方式。看板和月报估算手续费时跳过它们，
 * 否则现金单也会被按 Stripe 费率扣掉一笔不存在的手续费
 */
export const NO_PROCESSOR_FEE: readonly string[] = MANUAL_PAYMENT_METHODS;

/**
 * 是不是后台手动加的单。手动单没有任何线上支付痕迹：
 *   网站 Stripe 单有 payment_ref（cs_…）/ payment_intent_ref
 *   网站 e-Transfer 单下单时就记了 etransfer_amount_cents
 * 只有手动单允许在后台删除：网站单收过钱，删了账就对不上，要退款请走 Stripe。
 */
export function isManualOrder(o: {
  payment_method: string | null;
  payment_ref?: string | null;
  payment_intent_ref?: string | null;
  etransfer_amount_cents?: number | null;
}): boolean {
  return !!o.payment_method
    && (MANUAL_PAYMENT_METHODS as readonly string[]).includes(o.payment_method)
    && !o.payment_ref && !o.payment_intent_ref
    && o.etransfer_amount_cents == null;
}

/** 后台显示用的中文名 */
export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  card: "信用卡", wechat_pay: "微信支付", alipay: "支付宝", stripe: "Stripe",
  link: "Stripe Link", etransfer: "e-Transfer", cash: "现金", wechat_transfer: "微信转账", other: "其他", mock: "模拟支付",
};
