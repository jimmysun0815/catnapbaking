import type Stripe from "stripe";
import { markOrderPaid, releaseOrderHold } from "./orders";

/**
 * 顾客实际用的支付方式和 Stripe 收的手续费。webhook 和定时对账共用。
 *
 * session.payment_method_types 只是「这一单允许哪些方式」，取第一个会把
 * 支付宝付的单记成信用卡。要从 PaymentIntent 上看实际用的那一个。
 *
 * 付款完成的那一刻，Stripe 往往还没生成手续费记录（balance_transaction），
 * 要晚一两秒才有。读不到就隔一秒再读，最多三次；还是没有就不写，月报会按费率估算
 */
export async function paymentDetails(s: Stripe, paymentIntentId: string | null) {
  if (!paymentIntentId) return { method: null as string | null, feeCents: null as number | null };
  let method: string | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const pi = await s.paymentIntents.retrieve(paymentIntentId, {
        expand: ["payment_method", "latest_charge.balance_transaction"],
      });
      const pm = pi.payment_method;
      method = pm && typeof pm === "object" ? pm.type : method;
      const charge = pi.latest_charge;
      const bt = charge && typeof charge === "object" ? charge.balance_transaction : null;
      if (bt && typeof bt === "object") return { method, feeCents: bt.fee as number | null };
    } catch (e) {
      console.error("[stripe] 读取付款详情失败", paymentIntentId, e);
    }
    if (attempt < 2) await new Promise((r) => setTimeout(r, 1000));
  }
  return { method, feeCents: null };
}

/**
 * 按结账会话的当前状态处理一张订单。webhook 收到「付款完成」、定时对账查到「已付款」，
 * 都走这里，所以两边结果一致；markOrderPaid 只动还没付款的单，谁先到谁生效，不会重复发邮件。
 *
 * 返回：
 *   paid      这一次把订单标成了已付款
 *   already   订单之前就处理过了
 *   expired   结账已过期，名额已释放
 *   open      顾客还在结账，稍后再查
 *   skipped   不是我们的单，或者状态看不懂
 */
export async function applyCheckoutSession(
  s: Stripe,
  session: Stripe.Checkout.Session,
  eventId: string,
): Promise<"paid" | "already" | "expired" | "open" | "skipped"> {
  const orderNo = session.metadata?.order_no;
  if (!orderNo) return "skipped";

  if (session.status === "expired") {
    return (await releaseOrderHold(orderNo, "expired")) ? "expired" : "already";
  }
  // 钱没到账就不能标成已付款（延迟到账的支付方式会先 complete 再 paid）
  if (session.status === "open" || session.payment_status === "unpaid") return "open";

  // 退款事件只带 payment_intent，付款时不记下来，以后就对不上单
  const pi = typeof session.payment_intent === "string" ? session.payment_intent : null;
  const details = await paymentDetails(s, pi);
  const r = await markOrderPaid({
    orderNo,
    method: details.method ?? "card",
    eventId,                                   // 同一个事件只处理一次
    paymentRef: session.id,
    paymentIntentRef: pi,
    totalCents: session.amount_total ?? null,
    feeCents: details.feeCents,
    // 不用 Stripe 的 customer_details 覆盖联系人：那是持卡人信息，
    // 可能是帮朋友付款的人。取货认的是顾客在下单页填的取货人
    locale: session.metadata?.locale === "en" ? "en" : "zh",
    moneyReceived: true,
  });
  return r.alreadyDone ? "already" : "paid";
}
