import { redirect } from "next/navigation";
import Link from "next/link";
import { getOrdersForUser } from "@/lib/data";
import { getSessionUser } from "@/lib/supabase/server";
import { formatCents } from "@/lib/money";
import { PageShell } from "@/components/PageShell";
import type { Locale, Order } from "@/lib/types";
import { getIsTeaser } from "@/lib/site-mode";
import { fmtDateTime } from "@/lib/time";
import { itemLabel, shortOrderNo } from "@/lib/order-label";

// 顾客自己的订单，必须实时读取
export const dynamic = "force-dynamic";

/** 给顾客看的状态：超时没付、结账页取消、锁定已过期的待付款，统一算「未完成付款」 */
function displayStatus(o: Order): string {
  if (o.status === "expired" || o.status === "cancelled") return "unpaid";
  if (o.status === "pending" && o.expires_at && new Date(o.expires_at).getTime() <= Date.now()) return "unpaid";
  return o.status;
}

export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = raw as Locale;

  // 预热期下单相关页面一律回首页
  if (await getIsTeaser()) redirect(`/${locale}`);
  const zh = locale === "zh";

  const user = await getSessionUser();
  // 所有订单都列出来，包括没付成的，标清楚状态，顾客才不会以为单子丢了
  const orders = await getOrdersForUser(user?.id ?? null);

  const STATUS: Record<string, [string, string]> = {
    paid: ["已付款，备货中", "Paid — baking"],
    packed: ["已打包，等你来取", "Packed — ready for pickup"],
    picked_up: ["已取货", "Picked up"],
    no_show: ["未取货", "Not picked up"],
    refunded: ["已退款", "Refunded"],
    // 结账页还开着，30 分钟内付款就算数
    pending: ["待付款", "Awaiting payment"],
    // 超时没付、或在结账页取消了，名额已释放
    // 不写「未扣款」：付款通知没送到时（webhook 故障），钱可能已经扣了，订单却还停在这里
    unpaid: ["未完成付款", "Payment not completed"],
  };
  const statusOf = displayStatus;

  return (
    <PageShell locale={locale} user={user ? { name: user.name, email: user.email, isAdmin: user.isAdmin } : null}>
      <section className="page-shell">
        <div className="page-head">
          <div>
            <div className="section-index">{zh ? "我的订单" : "my orders"}</div>
            <h1>{zh ? "我的订单" : "My orders"}</h1>
          </div>
          <Link href={`/${locale}/login`} className="link-quiet">
            {zh ? "登录 / 切换账号 →" : "Sign in / switch account →"}
          </Link>
        </div>

        {orders.length === 0 && (
          <p className="notice-box" style={{ marginTop: 32 }}>
            {user
              ? (zh ? "还没有订单。" : "No orders yet.")
              : <>
                  {zh ? "登录后可以看到你的订单。" : "Sign in to see your orders. "}
                  <Link href={`/${locale}/login?next=${encodeURIComponent(`/${locale}/account`)}`} className="link-quiet">
                    {zh ? "去登录 →" : "Sign in →"}
                  </Link>
                </>}
          </p>
        )}

        <div className="order-history">
          {orders.map((o) => (
            <article className={`history-row ${statusOf(o) === "unpaid" ? "history-row-muted" : ""}`} key={o.id}>
              <div>
                <div className="history-no">
                  {zh ? "订单号 " : "Order "}{shortOrderNo(o.order_no)}
                  {STATUS[statusOf(o)] && <span className="history-status"> · {STATUS[statusOf(o)][zh ? 0 : 1]}</span>}
                </div>
                <div className="history-items">
                  {o.items.map((i, n) => (
                    <div key={n}>{itemLabel(i, locale)} × {i.quantity}</div>
                  ))}
                </div>
                <div className="history-date">
                  {fmtDateTime(o.created_at, locale)}
                </div>
                {/* e-Transfer 还没付：给个入口回到付款说明，金额和备注都在那 */}
                {o.payment_method === "etransfer" && statusOf(o) === "pending" && (
                  <Link href={`/${locale}/etransfer/${o.order_no}`} className="text-link" style={{ display: "inline-block", marginTop: 8 }}>
                    {zh ? "查看转账金额和备注 →" : "See amount & message →"}
                  </Link>
                )}
              </div>
              <div className="history-amount">{formatCents(o.total_cents, locale)}</div>
            </article>
          ))}
        </div>
      </section>
    </PageShell>
  );
}
