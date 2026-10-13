import { serviceClient } from "@/lib/supabase";
import { requireAdmin } from "@/lib/admin-guard";
import { formatCents } from "@/lib/money";
import { SITE_URL } from "@/lib/site";
import { CHANNEL_LABEL, type Channel } from "@/lib/attribution";
import QRCode from "qrcode";
import { QrManager, type QrRow, type QrStat, type QrPreview } from "@/components/QrManager";

export const dynamic = "force-dynamic";

type VisitRow = {
  session_id: string; first_channel: string; last_channel: string;
  first_qr_code_id: string | null; landing_path: string | null; first_at: string;
};
type OrderRow = {
  status: string; total_cents: number;
  attr_first_channel: string | null; attr_last_channel: string | null;
  attr_qr_code_id: string | null;
};
type WaitRow = { attr_first_channel: string | null };

const CHANNELS: Channel[] = ["qr", "search", "social", "paid", "referral", "direct"];

export default async function AnalyticsAdmin({
  searchParams,
}: { searchParams: Promise<{ model?: string }> }) {
  await requireAdmin();
  const { model } = await searchParams;
  // 首触=获客归属（谁让顾客第一次知道我们），末触=临门一脚
  const useFirst = model !== "last";

  const db = serviceClient();
  const [visitsRes, ordersRes, waitRes, qrRes] = await Promise.all([
    db ? db.from("visits").select("session_id, first_channel, last_channel, first_qr_code_id, landing_path, first_at")
       : Promise.resolve({ data: null }),
    db ? db.from("orders").select("status, total_cents, attr_first_channel, attr_last_channel, attr_qr_code_id")
       : Promise.resolve({ data: null }),
    db ? db.from("waitlist").select("attr_first_channel") : Promise.resolve({ data: null }),
    db ? db.from("qr_codes").select("*").order("created_at", { ascending: false })
       : Promise.resolve({ data: null }),
  ]);

  const visits = (visitsRes.data ?? []) as VisitRow[];
  const orders = (ordersRes.data ?? []) as OrderRow[];
  const waits = (waitRes.data ?? []) as WaitRow[];
  const qrRows = (qrRes.data ?? []) as QrRow[];

  // 只算已付款的单，pending 和过期的不该计入营收
  const paid = orders.filter((o) => ["paid", "packed", "picked_up"].includes(o.status));
  const chOf = (o: OrderRow) => (useFirst ? o.attr_first_channel : o.attr_last_channel);

  const rows = CHANNELS.map((ch) => {
    const v = visits.filter((x) => (useFirst ? x.first_channel : x.last_channel) === ch).length;
    const w = waits.filter((x) => x.attr_first_channel === ch).length;
    const os = paid.filter((o) => chOf(o) === ch);
    const rev = os.reduce((s, o) => s + o.total_cents, 0);
    return { ch, visits: v, waits: w, orders: os.length, rev, conv: v ? (os.length / v) * 100 : 0 };
  }).filter((r) => r.visits || r.orders || r.waits);

  const untracked = paid.filter((o) => !chOf(o)).length;

  // 预览图在服务端一次生成好，避免表格每行都去打一次接口
  const previews: QrPreview = {};
  for (const q of qrRows) {
    previews[q.code] = await QRCode.toString(`${SITE_URL}/q/${q.code}`, {
      type: "svg", errorCorrectionLevel: "H", margin: 2, width: 120,
      color: { dark: "#33241E", light: "#FFFFFF" },
    });
  }

  const qrStats: Record<string, QrStat> = {};
  for (const q of qrRows) {
    const v = visits.filter((x) => x.first_qr_code_id === q.id).length;
    const os = paid.filter((o) => o.attr_qr_code_id === q.id);
    qrStats[q.id] = {
      qr_code_id: q.id, visits: v, orders: os.length,
      revenue: os.reduce((s, o) => s + o.total_cents, 0),
    };
  }

  const totalVisits = visits.length;
  const totalRev = paid.reduce((s, o) => s + o.total_cents, 0);
  const last7 = visits.filter(
    (v) => Date.now() - new Date(v.first_at).getTime() < 7 * 86400_000
  ).length;

  const landing = Object.entries(
    visits.reduce<Record<string, number>>((acc, v) => {
      const p = v.landing_path || "/";
      acc[p] = (acc[p] ?? 0) + 1;
      return acc;
    }, {})
  ).sort((a, b) => b[1] - a[1]).slice(0, 8);

  return (
    <>
      <div className="admin-head">
        <div>
          <div className="section-index">analytics</div>
          <h1>流量来源</h1>
          <p className="admin-sub">
            访问按会话计，不是按翻页。只统计已付款的订单营收。
          </p>
        </div>
        <div className="model-switch">
          <a href="/admin/analytics" className={useFirst ? "is-on" : ""}>首触归因</a>
          <a href="/admin/analytics?model=last" className={!useFirst ? "is-on" : ""}>末触归因</a>
        </div>
      </div>

      <div className="stat-grid" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
        <div className="stat stat-accent">
          <div className="stat-key">访客</div>
          <div className="stat-val">{totalVisits}</div>
          <div className="stat-note">最近 7 天 {last7}</div>
        </div>
        <div className="stat">
          <div className="stat-key">留邮箱</div>
          <div className="stat-val">{waits.length}</div>
        </div>
        <div className="stat">
          <div className="stat-key">成交订单</div>
          <div className="stat-val">{paid.length}</div>
        </div>
        <div className="stat stat-dark">
          <div className="stat-key">营收</div>
          <div className="stat-val">{formatCents(totalRev)}</div>
        </div>
      </div>

      <section style={{ marginTop: 40 }}>
        <h2>按渠道</h2>
        {rows.length === 0 ? (
          <p className="admin-foot-note">还没有数据。网站有访客后这里才会出现内容。</p>
        ) : (
          <div className="table-scroll" style={{ marginTop: 16 }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>渠道</th><th className="num">访客</th><th className="num">留邮箱</th>
                  <th className="num">订单</th><th className="num">营收</th><th className="num">转化率</th>
                </tr>
              </thead>
              <tbody>
                {rows.sort((a, b) => b.rev - a.rev || b.visits - a.visits).map((r) => (
                  <tr key={r.ch}>
                    <td><strong>{CHANNEL_LABEL[r.ch]}</strong></td>
                    <td className="num">{r.visits}</td>
                    <td className="num">{r.waits}</td>
                    <td className="num">{r.orders}</td>
                    <td className="num">{r.rev ? formatCents(r.rev) : "—"}</td>
                    <td className="num">{r.visits ? `${r.conv.toFixed(1)}%` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {untracked > 0 && (
          <p className="admin-foot-note">
            另有 {untracked} 笔订单没有来源记录 —— 多半是统计上线前就下的单，
            或顾客屏蔽了 cookie。
          </p>
        )}
      </section>

      <section style={{ marginTop: 44 }}>
        <h2>二维码</h2>
        <p className="admin-sub" style={{ marginTop: 8 }}>
          短码印在盒子上就改不了，但它指向哪个页面随时能改 —— 换活动页不用重印。
          「扫描」是打开短链的次数，「访问」是去重后的人数。
          <br />
          下载给印刷用 <b>SVG</b>（矢量，放多大都不糊）；<b>PNG</b> 是 2048px，
          临时发给人看用。两者都用最高纠错等级 H，盒子沾油磨损也能扫出来。
        </p>
        <QrManager rows={qrRows} stats={qrStats} siteUrl={SITE_URL} previews={previews} />
      </section>

      {landing.length > 0 && (
        <section style={{ marginTop: 44 }}>
          <h2>落地页</h2>
          <div className="table-scroll" style={{ marginTop: 16 }}>
            <table className="admin-table">
              <thead><tr><th>路径</th><th className="num">访客</th></tr></thead>
              <tbody>
                {landing.map(([p, n]) => (
                  <tr key={p}><td>{p}</td><td className="num">{n}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <p className="admin-foot-note">
        统计只用第一方 cookie，不接任何第三方分析，数据不出自己的库。
        爬虫按 User-Agent 过滤，不计入。
      </p>
    </>
  );
}
