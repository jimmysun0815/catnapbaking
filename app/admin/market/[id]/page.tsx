import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin-guard";
import { getFlavoursForAdmin } from "@/lib/data";
import { ETRANSFER_EMAIL, ETRANSFER_PAYEE } from "@/lib/etransfer";
import { formatCents } from "@/lib/money";
import { MARKET_METHOD_LABEL, MARKET_METHODS, marketSummary } from "@/lib/market";
import { getMarketEvent, getMarketSales } from "@/lib/market-server";
import { MarketEventForm } from "@/components/MarketEventForm";
import { MarketPos } from "@/components/MarketPos";
import { MarketSales } from "@/components/MarketSales";

export const dynamic = "force-dynamic";

export default async function MarketEventPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const event = await getMarketEvent(id);
  if (!event) notFound();

  const [sales, all] = await Promise.all([getMarketSales(id), getFlavoursForAdmin()]);
  const s = marketSummary(event, sales);
  // 上架的单一口味，加上这场活动带过或卖过的（中途下架也还能看到）
  const flavours = all.filter((f) => !f.is_mix && (f.active !== false || f.id in event.stock || f.id in s.byFlavour))
    .map((f) => ({
      id: f.id, name: f.name_zh, sold: s.byFlavour[f.id] ?? 0,
      left: f.id in event.stock ? event.stock[f.id] - (s.byFlavour[f.id] ?? 0) : null,
    }));

  return (
    <>
      <div className="admin-head">
        <div>
          <div className="section-index"><Link href="/admin/market">← 线下活动</Link></div>
          <h1>{event.name}</h1>
          <p className="admin-sub">
            {event.event_date}{event.location && ` · ${event.location}`} · {formatCents(event.unit_price_cents)} 一块
            {event.bundle_qty && event.bundle_price_cents !== null && `，任选 ${event.bundle_qty} 块 ${formatCents(event.bundle_price_cents)}`}
          </p>
        </div>
      </div>

      <div className="mk-layout">
        {event.closed
          ? <div className="admin-alert">活动已结束，不能再记账。要继续卖，在页面底部重新打开。</div>
          : <MarketPos event={event} flavours={flavours} etransferEmail={ETRANSFER_EMAIL} etransferPayee={ETRANSFER_PAYEE} />}

        <div className="mk-side">
          <div className="stat-grid">
            <div className="stat stat-dark"><div className="stat-key">收入</div><div className="stat-val">{formatCents(s.revenue)}</div><div className="stat-note">{s.count} 笔</div></div>
            <div className="stat"><div className="stat-key">卖出</div><div className="stat-val">{s.cookies} 块</div></div>
            {event.donate_percent > 0 && (
              <div className="stat stat-accent" style={{ gridColumn: "1 / -1" }}>
                <div className="stat-key">要捐出 {event.donate_percent}%</div>
                <div className="stat-val">{formatCents(s.donation)}</div>
                <div className="stat-note">{event.donate_to}</div>
              </div>
            )}
          </div>

          <h2>口味</h2>
          <table className="admin-table"><tbody>
            {flavours.map((f) => (
              <tr key={f.id}><td>{f.name}</td><td className="num">卖出 {f.sold}</td><td className="num">{f.left === null ? "" : `剩 ${f.left}`}</td></tr>
            ))}
          </tbody></table>

          <h2>收款方式</h2>
          <table className="admin-table"><tbody>
            {MARKET_METHODS.map((m) => (
              <tr key={m}><td>{MARKET_METHOD_LABEL[m]}</td><td className="num">{s.byMethod[m].count} 笔</td><td className="num">{formatCents(s.byMethod[m].cents)}</td></tr>
            ))}
          </tbody></table>
        </div>
      </div>

      <div className="mk-settings"><h2>流水</h2><MarketSales sales={sales} /></div>
      <div className="mk-settings">
        <h2>活动设置</h2>
        <MarketEventForm key={JSON.stringify(event)} event={event} flavours={flavours} />
      </div>
    </>
  );
}
