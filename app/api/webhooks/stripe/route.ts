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

  // Stripe 的事件端点有两种格式，后台建端点时选的：
  //   Snapshot：请求里带着完整的对象（结账会话、Charge），用 constructEvent 验签
  //   Thin：只带一个通知和对象编号，用 parseEventNotification 验签，再去 Stripe 把对象查回来
  // 两种都接。线上正式环境第一次建的端点就是 Thin，用旧写法验签全部失败
  let type: string;
  let eventId: string;
  let object: unknown;
  try {
    const isThin = (() => {
      try { return (JSON.parse(raw) as { object?: string }).object === "v2.core.event"; } catch { return false; }
    })();
    if (isThin) {
      const note = await s.parseEventNotificationAsync(raw, sig, secret);
      type = note.type.replace(/^v1\./, "");     // v1.checkout.session.completed → checkout.session.completed
      eventId = note.id;
      // 只认我们订阅的两种对象，按编号去 Stripe 取回当前状态
      const rel = "related_object" in note ? note.related_object : null;
      object = rel?.type === "checkout.session" ? await s.checkout.sessions.retrieve(rel.id)
        : rel?.type === "charge" ? await s.charges.retrieve(rel.id)
        : null;
    } else {
      const event = await s.webhooks.constructEventAsync(raw, sig, secret);
      type = event.type;
      eventId = event.id;
      object = event.data.object;
    }
  } catch (err) {
    // 签名校验失败一律拒绝，防伪造。查回对象失败也走这里，返回 400 以外的码好让 Stripe 重推
    const msg = err instanceof Error ? err.message : String(err);
    const isSig = /signature|timestamp|header/i.test(msg);
    return NextResponse.json(
      { error: `${isSig ? "signature verification failed" : "could not load event object"}: ${msg}` },
      { status: isSig ? 400 : 500 }
    );
  }

  try {
    switch (type) {
      // 即时到账的方式（卡、支付宝）走 completed；
      // 延迟到账的方式先 completed（payment_status=unpaid），到账后再推 async_payment_succeeded
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = object as Stripe.Checkout.Session | null;
        const orderNo = session?.metadata?.order_no;
        if (!session || !orderNo) break;
        // 钱没到账就不能标成已付款。等 async_payment_succeeded 再处理
        if (session.payment_status === "unpaid") break;
        // 退款事件只带 payment_intent，付款时不记下来，以后就对不上单
        const pi = typeof session.payment_intent === "string" ? session.payment_intent : null;
        const details = await paymentDetails(s, pi);
        await markOrderPaid({
          orderNo,
          method: details.method ?? "card",
          eventId,                                 // Stripe 会重推，靠它幂等
          paymentRef: session.id,
          paymentIntentRef: pi,
          totalCents: session.amount_total ?? null,
          feeCents: details.feeCents,
          // 不用 Stripe 的 customer_details 覆盖联系人：那是持卡人信息，
          // 可能是帮朋友付款的人。取货认的是顾客在下单页填的取货人
          locale: session.metadata?.locale === "en" ? "en" : "zh",
          moneyReceived: true,
        });
        break;
      }

      case "checkout.session.expired":
      case "checkout.session.async_payment_failed": {
        // 30 分钟未付款或延迟付款失败，释放名额
        const orderNo = (object as Stripe.Checkout.Session | null)?.metadata?.order_no;
        if (orderNo) await releaseOrderHold(orderNo, "expired");
        break;
      }

      case "charge.refunded": {
        const charge = object as Stripe.Charge | null;
        const pi = typeof charge?.payment_intent === "string" ? charge.payment_intent : null;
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
