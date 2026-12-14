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

/** 后台显示用的中文名 */
export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  card: "信用卡", wechat_pay: "微信支付", alipay: "支付宝", stripe: "Stripe",
  link: "Stripe Link", etransfer: "e-Transfer", cash: "现金", wechat_transfer: "微信转账", other: "其他", mock: "模拟支付",
};
