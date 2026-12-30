import Link from "next/link";
import { requireAdmin } from "@/lib/admin-guard";
import { getFlavours } from "@/lib/data";
import { formatCents } from "@/lib/money";
import { marketSummary } from "@/lib/market";
import { getMarketEvents } from "@/lib/market-server";
import { MarketEventForm } from "@/components/MarketEventForm";

export const dynamic = "force-dynamic";

export default async function MarketPage() {
  await requireAdmin();
  const [{ ready, events, sales }, flavours] = await Promise.all([getMarketEvents(), getFlavours()]);
  const single = flavours.filter((f) => !f.is_mix).map((f) => ({ id: f.id, name: f.name_zh }));

  return (
    <>
      <div className="admin-head">
        <div>
          <div className="section-index">market</div>
          <h1>线下活动</h1>
          <p className="admin-sub">市集、义卖的现场收银和销量。和网站订单分开记，不占批次名额，也不计入看板和月报。</p>
        </div>
      </div>
      {!ready ? (
        <div className="admin-alert" style={{ marginTop: 24 }}>
          数据库还没准备好。请先在 Supabase 执行 018_market_events.sql，再刷新这一页。
        </div>
      ) : (
        <>
          <MarketEventForm flavours={single} />
          <div className="table-scroll" style={{ marginTop: 24 }}>
            <table className="admin-table">
              <thead><tr><th>活动</th><th>日期</th><th className="num">卖出</th><th className="num">收入</th><th className="num">捐款</th></tr></thead>
              <tbody>
                {events.map((e) => {
                  const s = marketSummary(e, sales.filter((x) => x.event_id === e.id));
                  return (
                    <tr key={e.id}>
                      <td><Link href={`/admin/market/${e.id}`} className="link-btn">{e.name}</Link>{e.closed ? "（已结束）" : ""}</td>
                      <td>{e.event_date}</td>
                      <td className="num">{s.cookies} 块</td>
                      <td className="num">{formatCents(s.revenue)}</td>
                      <td className="num">{e.donate_percent ? formatCents(s.donation) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
