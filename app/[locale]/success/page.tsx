import Link from "next/link";
import { PageShell } from "@/components/PageShell";
import { CatMarkLarge } from "@/components/BrandMark";
import { ClearCart } from "@/components/ClearCart";
import { AutoRefresh } from "@/components/AutoRefresh";
import { getOrderByNo } from "@/lib/orders";
import { getWeChatContact } from "@/lib/contact";
import { WeChatCard } from "@/components/WeChatCard";
import { getSessionUser } from "@/lib/supabase/server";
import { formatCents } from "@/lib/money";
import { fmtSlot } from "@/lib/time";
import { itemLabel, shortOrderNo } from "@/lib/order-label";
import type { Locale } from "@/lib/types";

// 订单状态要实时读：从 Stripe 跳回来时 webhook 可能还没到
export const dynamic = "force-dynamic";

export default async function SuccessPage({
  params, searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ order?: string }>;
}) {
  const [{ locale: raw }, { order: orderNo }] = await Promise.all([params, searchParams]);
  const locale = raw as Locale;
  const zh = locale === "zh";

  const [user, found, wechat] = await Promise.all([
    getSessionUser(),
    orderNo ? getOrderByNo(orderNo) : null,
    getWeChatContact(),
  ]);
  const nav = user ? { name: user.name, email: user.email, isAdmin: user.isAdmin } : null;

  // 订单详情只给下单的人看。订单号是可以猜的，
  // 不核对归属的话，随便改一下 URL 就能看到别人的取货时间和地址
  const order = found && user && found.profile_id === user.id ? found : null;

  const paid = order ? ["paid", "packed", "picked_up"].includes(order.status) : false;
  const pending = order?.status === "pending";
  const lapsed = order ? ["expired", "cancelled"].includes(order.status) : false;

  const items = ((order?.order_items ?? []) as Array<{
    variant_name_zh: string; variant_name_en: string; quantity: number; unit_price_cents: number;
    flavours?: { name_zh: string; name_en: string } | null;
  }>);
  const slot = order?.pickup_slots as { starts_at: string; ends_at: string } | null | undefined;
  const off = order ? Math.max(0, order.subtotal_cents - order.total_cents) : 0;

  const title = lapsed
    ? (zh ? "这一单没有完成付款" : "This order wasn't paid")
    : pending
      ? (zh ? "正在确认付款…" : "Confirming your payment…")
      : (zh ? "谢谢，我们开始准备了" : "Thank you — we're on it");

  const lede = lapsed
    ? (zh
        ? "名额已经释放，没有扣款。想要的话可以重新下一单。"
        : "The spot was released and you weren't charged. You're welcome to order again.")
    : pending
      ? (zh
          ? "付款结果通常几秒内就会到。这个页面会自动更新，不用重复付款。"
          : "This usually takes a few seconds. The page updates by itself — no need to pay again.")
      : (zh
          ? `确认邮件已发到${order?.contact_email ? ` ${order.contact_email}` : "你的邮箱"}，里面有取货地址和时段。取货前一天我们还会再提醒一次。`
          : `A confirmation is on its way to ${order?.contact_email || "your email"} with the pickup address and time. We'll remind you the day before.`);

  return (
    <PageShell locale={locale} user={nav}>
      {/* 付款没成就不清草稿，顾客回下单页还能接着来 */}
      {!lapsed && <ClearCart />}
      {pending && <AutoRefresh />}

      <section className="success-shell">
        <div className="success-seal">
          <CatMarkLarge size={96} />
        </div>
        <h1>{title}</h1>
        {orderNo && (
          <p className="success-no">{zh ? "订单号 " : "Order "}{shortOrderNo(orderNo)}</p>
        )}
        <p className="success-lede">{lede}</p>

        {/* 订单摘要直接放在这一页：手机上顾客习惯截个图，不用再去翻邮件 */}
        {order && (paid || pending) && (
          <div className="pay-summary success-summary">
            {items.map((i, n) => (
              <div className="pay-row" key={n}>
                <span>{itemLabel(i, locale)} × {i.quantity}</span>
                <b>{formatCents(i.unit_price_cents * i.quantity, locale)}</b>
              </div>
            ))}
            {off > 0 && (
              <div className="pay-row">
                <span>{zh ? "优惠" : "Discount"}</span>
                <b>−{formatCents(off, locale)}</b>
              </div>
            )}
            <div className="pay-row">
              <span>{zh ? "合计" : "Total"}</span>
              <b>{formatCents(order.total_cents, locale)}</b>
            </div>
            {slot && (
              <div className="pay-row">
                <span>{zh ? "自取时间" : "Pickup time"}</span>
                <b>{fmtSlot(slot.starts_at, slot.ends_at, locale)}</b>
              </div>
            )}
            {order.batches?.pickup_address && (
              <div className="pay-row">
                <span>{zh ? "自取地点" : "Pickup location"}</span>
                <b>{order.batches.pickup_address}</b>
              </div>
            )}
          </div>
        )}

        {/* 付款没成的单不引导加微信，先让顾客回去重新下单 */}
        {!lapsed && <WeChatCard wechatId={wechat.wechatId} qrUrl={wechat.wechatQrUrl} locale={locale} />}

        <Link href={lapsed ? `/${locale}/order` : `/${locale}/account`} className="order-button">
          {lapsed ? (zh ? "回到下单页" : "Back to ordering") : (zh ? "查看我的订单" : "View my orders")}
        </Link>
      </section>
    </PageShell>
  );
}
