import { redirect } from "next/navigation";
import Link from "next/link";
import { getOrdersForUser } from "@/lib/data";
import { getSessionUser } from "@/lib/supabase/server";
import { formatCents } from "@/lib/money";
import { PageShell } from "@/components/PageShell";
import type { Locale } from "@/lib/types";
import { getIsTeaser } from "@/lib/site-mode";
import { fmtDateTime } from "@/lib/time";
import { itemLabel, shortOrderNo } from "@/lib/order-label";

// 顾客自己的订单，必须实时读取
export const dynamic = "force-dynamic";

export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = raw as Locale;

  // 预热期下单相关页面一律回首页
  if (await getIsTeaser()) redirect(`/${locale}`);
  const zh = locale === "zh";

  const user = await getSessionUser();
  // 没付成的单（还在锁定中的、超时的、取消的）不算「买过的」，不在这里列出来
  const orders = (await getOrdersForUser(user?.id ?? null))
    .filter((o) => !["pending", "expired", "cancelled"].includes(o.status));

  const STATUS: Record<string, [string, string]> = {
    paid: ["已付款，备货中", "Paid — baking"],
    packed: ["已打包，等你来取", "Packed — ready for pickup"],
    picked_up: ["已取货", "Picked up"],
    no_show: ["未取货", "Not picked up"],
    refunded: ["已退款", "Refunded"],
  };

  return (
    <PageShell locale={locale} user={user ? { name: user.name, email: user.email, isAdmin: user.isAdmin } : null}>
      <section className="page-shell">
        <div className="page-head">
          <div>
            <div className="section-index">{zh ? "我的订单" : "my orders"}</div>
            <h1>{zh ? "你买过的" : "What you've ordered"}</h1>
          </div>
          <Link href={`/${locale}/login`} className="link-quiet">
            {zh ? "登录 / 切换账号 →" : "Sign in / switch account →"}
          </Link>
        </div>

        {orders.length === 0 && (
          <p className="notice-box" style={{ marginTop: 32 }}>
            {user
              ? (zh ? "还没有订单。" : "No orders yet.")
              : (zh ? "登录后可以看到你的订单。" : "Sign in to see your orders.")}
          </p>
        )}

        <div className="order-history">
          {orders.map((o) => (
            <article className="history-row" key={o.id}>
              <div>
                <div className="history-no">
                  {zh ? "订单号 " : "Order "}{shortOrderNo(o.order_no)}
                  {STATUS[o.status] && <span className="history-status"> · {STATUS[o.status][zh ? 0 : 1]}</span>}
                </div>
                <div className="history-items">
                  {o.items.map((i, n) => (
                    <div key={n}>{itemLabel(i, locale)} × {i.quantity}</div>
                  ))}
                </div>
                <div className="history-date">
                  {fmtDateTime(o.created_at, locale)}
                </div>
              </div>
              <div className="history-amount">{formatCents(o.total_cents, locale)}</div>
            </article>
          ))}
        </div>

        <p className="admin-foot-note" style={{ maxWidth: 560 }}>
          {zh
            ? "企业订单可在这里下载含 GST 号的 PDF 发票，用于报销。"
            : "Corporate orders can download a PDF invoice with our GST number here."}
        </p>
      </section>
    </PageShell>
  );
}
