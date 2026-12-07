import { getCurrentBatch, getOrders, usingDemoData } from "@/lib/data";
import { formatCents, stripeFeeCents } from "@/lib/money";
import { requireAdmin } from "@/lib/admin-guard";
import { shortOrderNo } from "@/lib/order-label";

// 实时数据
export const dynamic = "force-dynamic";

const PAID = ["paid", "packed", "picked_up", "no_show"];
const CHANNEL: Record<string, string> = { web: "网站", wechat: "微信群", b2b: "企业礼盒", platform: "平台" };
const METHOD: Record<string, string> = { card: "信用卡", wechat_pay: "微信支付", alipay: "支付宝", etransfer: "e-Transfer", cash: "现金" };

function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "accent" | "dark" }) {
  return (
    <div className={`stat ${tone === "accent" ? "stat-accent" : tone === "dark" ? "stat-dark" : ""}`}>
      <div className="stat-key">{label}</div>
      <div className="stat-val">{value}</div>
      {note && <div className="stat-note">{note}</div>}
    </div>
  );
}

function Bar({ label, value, total, right, alt }: { label: string; value: number; total: number; right: string; alt?: boolean }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="bar-row">
      <div className="bar-head"><span>{label}</span><b>{right} · {pct}%</b></div>
      <div className="bar-track"><div className={`bar-fill ${alt ? "bar-fill-2" : ""}`} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

const STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: "待付款", cls: "pill-quiet" },
  paid: { label: "已付款", cls: "pill-paid" },
  packed: { label: "已打包", cls: "pill-paid" },
  picked_up: { label: "已取货", cls: "pill-quiet" },
  no_show: { label: "未取货", cls: "pill-warn" },
  refunded: { label: "已退款", cls: "pill-warn" },
  expired: { label: "已过期", cls: "pill-quiet" },
  cancelled: { label: "已取消", cls: "pill-quiet" },
};

type DashOrder = Awaited<ReturnType<typeof getOrders>>[number];

function RecentTable({ list }: { list: DashOrder[] }) {
  return (
    <div className="table-scroll" style={{ marginTop: 16 }}>
      <table className="admin-table">
        <thead>
          <tr>
            <th>订单号</th><th>顾客</th><th>渠道</th><th>支付</th><th>状态</th><th className="num">金额</th>
          </tr>
        </thead>
        <tbody>
          {list.map((o) => {
            const s = STATUS[o.status] ?? { label: o.status, cls: "pill-quiet" };
            return (
              <tr key={o.id}>
                <td>
                  <div style={{ fontSize: 15, fontWeight: 600 }}>{shortOrderNo(o.order_no)}</div>
                  <div style={{ color: "#a89684", fontSize: 10.5 }}>{o.order_no}</div>
                </td>
                <td>{o.contact_name}</td>
                <td style={{ color: "#826b5a" }}>{CHANNEL[o.channel] ?? o.channel}</td>
                <td style={{ color: "#826b5a" }}>{o.payment_method ? METHOD[o.payment_method] ?? o.payment_method : "—"}</td>
                <td><span className={`pill ${s.cls}`}>{s.label}</span></td>
                <td className="num">{formatCents(o.total_cents)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default async function AdminDashboard() {
  await requireAdmin();
  const [batch, orders] = await Promise.all([getCurrentBatch(), getOrders()]);

  const paid = orders.filter((o) => PAID.includes(o.status));
  const unpaid = orders.filter((o) => !PAID.includes(o.status));
  const gross = paid.reduce((s, o) => s + o.total_cents, 0);
  const boxes = paid.reduce((s, o) => s + o.items.reduce((n, i) => n + i.quantity, 0), 0);
  const cookies = paid.reduce((s, o) => s + o.items.reduce((n, i) => n + i.quantity * i.cookie_count, 0), 0);
  const fees = paid
    .filter((o) => o.payment_method && !["etransfer", "cash"].includes(o.payment_method))
    .reduce((s, o) => s + (o.fee_cents || stripeFeeCents(o.total_cents)), 0);
  const avg = paid.length ? Math.round(gross / paid.length) : 0;

  const byChannel = new Map<string, number>();
  const byMethod = new Map<string, number>();
  for (const o of paid) {
    byChannel.set(o.channel, (byChannel.get(o.channel) ?? 0) + o.total_cents);
    const k = o.payment_method ?? "unknown";
    byMethod.set(k, (byMethod.get(k) ?? 0) + o.total_cents);
  }

  // 简报：保本约 160 盒/月，目标 300 → 600
  const BREAKEVEN = 160, TARGET = 300;

  return (
    <>
      <div className="admin-head">
        <div>
          <div className="section-index">dashboard</div>
          <h1>看板</h1>
        </div>
        {usingDemoData && <span className="tag-demo">演示数据</span>}
      </div>

      <div className="stat-grid">
        <Stat label="毛收入" value={formatCents(gross)} note={`${paid.length} 单`} tone="accent" />
        <Stat label="Stripe 手续费" value={formatCents(fees)} note={gross ? `占 ${((fees / gross) * 100).toFixed(1)}%` : undefined} />
        <Stat label="净收入" value={formatCents(gross - fees)} />
        <Stat label="客单价" value={formatCents(avg)} />
      </div>

      <div className="stat-grid" style={{ marginTop: 12 }}>
        <Stat label="盒数" value={String(boxes)} note={`${cookies} 块曲奇`} />
        <Stat label="距保本" value={`${Math.max(0, BREAKEVEN - boxes)} 盒`} note={`保本 ${BREAKEVEN} 盒/月`} />
        <Stat label="距目标" value={`${Math.max(0, TARGET - boxes)} 盒`} note={`目标 ${TARGET} 盒/月`} />
        <Stat
          label="本期产能"
          value={batch ? `${batch.boxes_taken}/${batch.capacity_boxes}` : "—"}
          note={batch ? `利用率 ${Math.round((batch.boxes_taken / batch.capacity_boxes) * 100)}%` : undefined}
          tone="dark"
        />
      </div>

      <div style={{ display: "grid", gap: "44px", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", marginTop: 46 }}>
        <section>
          <h2>渠道占比</h2>
          <p className="admin-sub">目标：厨房自取 40 · 自送 25 · 平台 20 · 微信团购 15</p>
          <div style={{ marginTop: 14, borderTop: "1px solid rgba(51,36,30,.14)" }}>
            {[...byChannel.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => (
              <Bar key={k} label={CHANNEL[k] ?? k} value={v} total={gross} right={formatCents(v)} />
            ))}
          </div>
        </section>

        <section>
          <h2>支付方式</h2>
          <p className="admin-sub">微信和支付宝占比决定这两个通道值不值得留着</p>
          <div style={{ marginTop: 14, borderTop: "1px solid rgba(51,36,30,.14)" }}>
            {[...byMethod.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => (
              <Bar key={k} label={METHOD[k] ?? k} value={v} total={gross} right={formatCents(v)} alt />
            ))}
          </div>
        </section>
      </div>

      <section style={{ marginTop: 50 }}>
        <h2>最近订单</h2>
        {paid.length === 0
          ? <p className="admin-sub" style={{ marginTop: 12 }}>还没有付款成功的订单。</p>
          : <RecentTable list={paid.slice(0, 8)} />}
        {/* 待付款、过期、取消、退款的默认收起 */}
        {unpaid.length > 0 && (
          <details className="order-subgroup">
            <summary>未成交 {unpaid.length} 单（待付款、已过期、已取消、已退款）</summary>
            <RecentTable list={unpaid.slice(0, 20)} />
          </details>
        )}
      </section>
    </>
  );
}
