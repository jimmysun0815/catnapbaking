import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { markOrderPaid, releaseOrderHold, markOrderRefunded } from "@/lib/orders";

/**
 * Stripe webhook。Stripe 开户后配上 STRIPE_WEBHOOK_SECRET 即生效。
 *
 * 这里是「30 分钟释放名额」的实现：不轮询数据库，
 * 由 Stripe 在 session 过期时推送 checkout.session.expired。
 * 所以我们不需要小时级以下的 cron，Vercel 每天一次的额度就够。
 *
 * 状态流转全部委托给 lib/orders.ts，和模拟支付走同一套逻辑。
 */
/**
 * 顾客实际用的支付方式和 Stripe 收的手续费。
 *
 * session.payment_method_types 只是「这一单允许哪些方式」，取第一个会把
 * 支付宝付的单记成信用卡。要从 PaymentIntent 上看实际用的那一个。
 * 手续费在 Charge 的 balance_transaction 上；没取到也不影响标记付款。
 */
async function paymentDetails(s: Stripe, paymentIntentId: string | null) {
  if (!paymentIntentId) return { method: null, feeCents: null };
  let method: string | null = null;
  // 付款完成的那一刻，Stripe 往往还没生成手续费记录（balance_transaction），
  // 要晚一两秒才有。实测线上第一单就因此记成了 0。读不到就隔一秒再读，最多三次；
  // 还是没有就不写，月报会按费率估算
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const pi = await s.paymentIntents.retrieve(paymentIntentId, {
        expand: ["payment_method", "latest_charge.balance_transaction"],
      });
      const pm = pi.payment_method;
      method = pm && typeof pm === "object" ? pm.type : method;
      const charge = pi.latest_charge;
      const bt = charge && typeof charge === "object" ? charge.balance_transaction : null;
      if (bt && typeof bt === "object") return { method, feeCents: bt.fee };
    } catch (e) {
      console.error("[webhook] 读取付款详情失败", paymentIntentId, e);
    }
    if (attempt < 2) await new Promise((r) => setTimeout(r, 1000));
  }
  return { method, feeCents: null };
}

export async function POST(req: Request) {
  const s = stripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!s || !secret) {
    return NextResponse.json({ error: "stripe not configured" }, { status: 503 });
  }

  const sig = req.headers.get("stripe-signature");
  if (!sig) return NextResponse.json({ error: "missing signature" }, { status: 400 });

  const raw = await req.text();
  let event: Stripe.Event;
  try {
    event = await s.webhooks.constructEventAsync(raw, sig, secret);
  } catch (err) {
    // 签名校验失败一律拒绝，防伪造
    return NextResponse.json(
      { error: `signature verification failed: ${err instanceof Error ? err.message : err}` },
      { status: 400 }
    );
  }

  try {
    switch (event.type) {
      // 即时到账的方式（卡、微信、支付宝）走 completed；
      // 延迟到账的方式先 completed（payment_status=unpaid），到账后再推 async_payment_succeeded
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object;
        const orderNo = session.metadata?.order_no;
        if (!orderNo) break;
        // 钱没到账就不能标成已付款。等 async_payment_succeeded 再处理
        if (session.payment_status === "unpaid") break;
        // 退款事件只带 payment_intent，付款时不记下来，以后就对不上单
        const pi = typeof session.payment_intent === "string" ? session.payment_intent : null;
        const details = await paymentDetails(s, pi);
        await markOrderPaid({
          orderNo,
          method: details.method ?? "card",
          eventId: event.id,                       // Stripe 会重推，靠它幂等
          paymentRef: session.id,
          paymentIntentRef: pi,
          totalCents: session.amount_total ?? null,
          feeCents: details.feeCents,
          contact: {
            name: session.customer_details?.name ?? undefined,
            phone: session.customer_details?.phone ?? undefined,
            email: session.customer_details?.email ?? undefined,
          },
          locale: session.metadata?.locale === "en" ? "en" : "zh",
          moneyReceived: true,
        });
        break;
      }

      case "checkout.session.expired":
      case "checkout.session.async_payment_failed": {
        // 30 分钟未付款或延迟付款失败，释放名额
        const orderNo = event.data.object.metadata?.order_no;
        if (orderNo) await releaseOrderHold(orderNo, "expired");
        break;
      }

      case "charge.refunded": {
        const charge = event.data.object;
        const pi = typeof charge.payment_intent === "string" ? charge.payment_intent : null;
        if (pi) await markOrderRefunded(pi);
        break;
      }
    }
  } catch (e) {
    // 返回 500 让 Stripe 重推
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 }
    );
  }

  return NextResponse.json({ received: true });
}
