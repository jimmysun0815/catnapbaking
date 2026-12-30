import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { releaseOrderHold, markOrderRefunded } from "@/lib/orders";
import { applyCheckoutSession } from "@/lib/stripe-sync";
import { applyMarketSession, markMarketRefunded } from "@/lib/market-server";

/**
 * Stripe webhook。Stripe 开户后配上 STRIPE_WEBHOOK_SECRET 即生效。
 *
 * 这里是「30 分钟释放名额」的实现：不轮询数据库，
 * 由 Stripe 在 session 过期时推送 checkout.session.expired。
 * 所以我们不需要小时级以下的 cron，Vercel 每天一次的额度就够。
 *
 * 状态流转全部委托给 lib/orders.ts，和模拟支付走同一套逻辑。
 */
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
    // 线下活动的扫码付（/admin/market）和网站订单分开记
    const market = type.startsWith("checkout.session.") ? object as Stripe.Checkout.Session | null : null;
    if (market?.metadata?.market_sale_id) {
      await applyMarketSession(market);
      return NextResponse.json({ received: true });
    }

    switch (type) {
      // 即时到账的方式（卡、支付宝）走 completed；
      // 延迟到账的方式先 completed（payment_status=unpaid），到账后再推 async_payment_succeeded
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = object as Stripe.Checkout.Session | null;
        if (session) await applyCheckoutSession(s, session, eventId);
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
        if (pi && !(await markMarketRefunded(pi))) await markOrderRefunded(pi);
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
