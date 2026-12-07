import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageShell } from "@/components/PageShell";
import { CopyField, EtransferWatch } from "@/components/EtransferPay";
import { getOrderByNo } from "@/lib/orders";
import { getSessionUser } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/supabase";
import { getIsTeaser } from "@/lib/site-mode";
import { formatCents } from "@/lib/money";
import { fmtSlot } from "@/lib/time";
import { itemLabel, shortOrderNo } from "@/lib/order-label";
import { ETRANSFER_EMAIL, ETRANSFER_PAYEE, etransferMemo } from "@/lib/etransfer";
import type { Locale } from "@/lib/types";

// 付款状态要实时读
export const dynamic = "force-dynamic";

type Item = {
  variant_name_zh: string; variant_name_en: string; quantity: number; unit_price_cents: number;
  flavours?: { name_zh: string; name_en: string } | null;
};

/** 演示模式（没接数据库）用的示例单 */
function demoOrder(orderNo: string) {
  return {
    order_no: orderNo, status: "pending", total_cents: 4599, subtotal_cents: 4600,
    etransfer_amount_cents: 4599, etransfer_cents_off: 1, discount_cents: 0,
    expires_at: new Date(Date.now() + 12 * 3600_000).toISOString(),
    order_items: [{
      variant_name_zh: "12 个礼盒", variant_name_en: "Gift Box of 12", quantity: 1, unit_price_cents: 4600,
      flavours: { name_zh: "比利时深夜", name_en: "Belgian Midnight" },
    }],
    pickup_slots: null,
  };
}

export default async function EtransferPage({
  params,
}: { params: Promise<{ locale: string; orderNo: string }> }) {
  const { locale: raw, orderNo } = await params;
  const locale = raw as Locale;
  const zh = locale === "zh";
  if (await getIsTeaser()) redirect(`/${locale}`);

  const [user, found] = await Promise.all([getSessionUser(), getOrderByNo(orderNo)]);

  // 只给下单的人看。订单号能猜，不核对归属就能看到别人的金额和取货时间
  if (isConfigured) {
    if (!user) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/etransfer/${orderNo}`)}`);
    if (!found || (found.profile_id !== user.id && !user.isAdmin)) notFound();
    if (found.payment_method !== "etransfer") redirect(`/${locale}/success?order=${orderNo}`);
    // 已付款：直接去成功页
    if (["paid", "packed", "picked_up", "no_show"].includes(found.status)) redirect(`/${locale}/success?order=${orderNo}`);
  }

  // 演示模式没有数据库，给一张示例单看效果
  const order = found ?? demoOrder(orderNo);


  const amount = formatCents(order.etransfer_amount_cents ?? order.total_cents, locale);
  const amountPlain = ((order.etransfer_amount_cents ?? order.total_cents) / 100).toFixed(2);
  const memo = etransferMemo(order.order_no);
  const lapsed = ["expired", "cancelled"].includes(order.status);
  const deadline = order.expires_at
    ? new Date(order.expires_at).toLocaleString(zh ? "zh-CN" : "en-CA", {
        timeZone: "America/Vancouver", month: zh ? "numeric" : "short", day: "numeric",
        weekday: "short", hour: "numeric", minute: "2-digit",
      })
    : null;
  const items = (order.order_items ?? []) as Item[];
  const slot = order.pickup_slots as { starts_at: string; ends_at: string } | null;
  const couponOff = Number(order.discount_cents ?? 0);
  const centsOff = Number(order.etransfer_cents_off ?? 0);

  return (
    <PageShell locale={locale}>
      {!lapsed && <EtransferWatch orderNo={order.order_no} />}
      <div className="et-page">
        <div className="section-index">{zh ? "订单" : "order"} {shortOrderNo(order.order_no)}</div>
        {lapsed ? (
          <>
            <h1>{zh ? "这一单已经超时" : "This order has expired"}</h1>
            <p className="et-lede">
              {zh
                ? "没有在期限内收到转账，名额已经释放。如果你已经转了，别担心，到账后我们会联系你；也可以通过微信找我们。"
                : "We didn't receive the transfer in time, so the spot was released. If you've already sent it, don't worry — we'll be in touch once it arrives."}
            </p>
            <Link href={`/${locale}/order`} className="order-button">{zh ? "重新下单" : "Order again"}</Link>
          </>
        ) : (
          <>
            <h1>{zh ? "请用 e-Transfer 完成付款" : "Send your Interac e-Transfer"}</h1>
            <p className="et-lede">
              {zh
                ? "打开网银，发一笔 Interac e-Transfer。金额和备注照下面填，到账后几分钟内自动确认，这个页面会自己更新，你也会收到确认邮件。"
                : "Open your online banking and send an Interac e-Transfer. Use the exact amount and message below — it's confirmed automatically within a few minutes of arriving, and this page updates on its own."}
            </p>

            <div className="et-card">
              <CopyField locale={locale} label={zh ? "1 · 转账金额（请转这个精确金额）" : "1 · Amount (exactly this)"}
                value={amount} copyValue={amountPlain}
                hint={centsOff > 0
                  ? (zh ? "零头是为了自动认出你的订单，比原价少几分钱。" : "The odd cents help us match your payment — a few cents less than the list price.")
                  : undefined} />
              <CopyField locale={locale} label={zh ? "2 · 收款邮箱" : "2 · Send to"} value={ETRANSFER_EMAIL}
                hint={zh ? `收款人会显示为 ${ETRANSFER_PAYEE}，已开通自动入账，不需要安全问题。` : `Shows as ${ETRANSFER_PAYEE}. Autodeposit is on — no security question needed.`} />
              <CopyField locale={locale} label={zh ? "3 · 备注 / Message" : "3 · Message"} value={memo}
                hint={zh ? "只写这三位数就行。忘了写也没关系，我们会人工核对，只是确认会慢一点。" : "Just these three digits. If you forget, we'll match it by hand — it just takes a little longer."} />
              {deadline && (
                <p className="et-deadline">
                  {zh ? `请在 ${deadline} 之前转账，超时名额会释放。` : `Please send by ${deadline}, after which the spot is released.`}
                </p>
              )}
            </div>

            <p className="et-waiting" role="status">
              <span className="et-dot" />
              {zh ? "正在等待到账…" : "Waiting for your transfer…"}
            </p>
          </>
        )}

        <div className="et-summary">
          {items.map((i, n) => (
            <div key={n} className="et-line">
              <span>{itemLabel(i, locale)} × {i.quantity}</span>
              <span>{formatCents(i.unit_price_cents * i.quantity, locale)}</span>
            </div>
          ))}
          {couponOff > 0 && (
            <div className="et-line et-off">
              <span>{zh ? "优惠" : "Discount"}</span><span>−{formatCents(couponOff, locale)}</span>
            </div>
          )}
          {centsOff > 0 && (
            <div className="et-line et-off">
              <span>{zh ? "e-Transfer 零头" : "e-Transfer cents"}</span><span>−{formatCents(centsOff, locale)}</span>
            </div>
          )}
          <div className="et-line et-total"><span>{zh ? "应付" : "Total"}</span><span>{amount}</span></div>
          {slot && (
            <div className="et-pickup">{zh ? "取货：" : "Pickup: "}{fmtSlot(slot.starts_at, slot.ends_at, locale)}</div>
          )}
        </div>
      </div>
    </PageShell>
  );
}
