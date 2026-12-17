import { getBakeableBatches, getBatchById, getFlavours, getOrders, getProducts } from "@/lib/data";
import { formatCents } from "@/lib/money";
import { requireAdmin } from "@/lib/admin-guard";
import { itemLabel, shortOrderNo } from "@/lib/order-label";
import { serviceClient } from "@/lib/supabase";
import { BATCHES } from "@/lib/seed";
import { fmtDay } from "@/lib/time";
import { OrderFulfilment } from "@/components/OrderFulfilment";
import { ManualOrderForm } from "@/components/ManualOrderForm";
import type { Batch } from "@/lib/types";
import { PAYMENT_METHOD_LABEL, isManualOrder } from "@/lib/payment-methods";
import { ManualOrderDelete } from "@/components/ManualOrderDelete";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; cls: string }> = {
  pending:   { label: "待付款",  cls: "pill-quiet" },
  paid:      { label: "已付款",  cls: "pill-paid" },
  packed:    { label: "已打包",  cls: "pill-paid" },
  picked_up: { label: "已取货",  cls: "pill-quiet" },
  no_show:   { label: "未取货",  cls: "pill-warn" },
  refunded:  { label: "已退款",  cls: "pill-warn" },
  expired:   { label: "已过期",  cls: "pill-quiet" },
  cancelled: { label: "已取消",  cls: "pill-quiet" },
};
const CHANNEL: Record<string, string> = { web: "网站", wechat: "微信群", b2b: "企业礼盒", platform: "平台" };
const METHOD = PAYMENT_METHOD_LABEL;

const BATCH_STATUS: Record<string, string> = {
  draft: "草稿", open: "开放中", closed: "已截单", completed: "已完成", cancelled: "已取消",
};
/** 算进成交的状态 */
const SOLD = ["paid", "packed", "picked_up", "no_show"];

type BatchInfo = { id: string; name_zh: string; status: string; opens_at: string; closes_at: string };

type AdminOrder = Awaited<ReturnType<typeof getOrders>>[number];

function OrderTable({ list }: { list: AdminOrder[] }) {
  return (
    <div className="table-scroll" style={{ marginTop: 4 }}>
      <table className="admin-table" style={{ minWidth: 900 }}>
        <thead>
          <tr>
            <th>订单号</th><th>顾客</th><th>明细</th><th>渠道</th><th>支付</th><th>状态</th><th>取货</th><th className="num">金额</th>
          </tr>
        </thead>
        <tbody>
          {list.map((o) => {
            const s = STATUS[o.status] ?? { label: o.status, cls: "pill-quiet" };
            const manual = isManualOrder(o as typeof o & { payment_ref?: string | null; payment_intent_ref?: string | null; etransfer_amount_cents?: number | null });
            return (
              <tr key={o.id}>
                <td>
                  <div style={{ fontSize: 15, fontWeight: 600 }}>{shortOrderNo(o.order_no)}</div>
                  <div style={{ color: "#a89684", fontSize: 10.5 }}>{o.order_no}</div>
                </td>
                <td>
                  <div>{o.contact_name}</div>
                  <div style={{ color: "#826b5a", fontSize: 11 }}>{o.contact_phone}</div>
                </td>
                <td style={{ color: "#6c5042" }}>
                  {o.items.map((i, n) => <div key={n}>{itemLabel(i)} × {i.quantity}</div>)}
                  {o.gift_message && <div style={{ color: "#b65f3e", fontSize: 11, marginTop: 4 }}>礼品留言：{o.gift_message}</div>}
                </td>
                <td style={{ color: "#826b5a" }}>{CHANNEL[o.channel] ?? o.channel}</td>
                <td style={{ color: "#826b5a" }}>
                  {o.payment_method ? METHOD[o.payment_method] ?? o.payment_method : "—"}
                  {manual && <div style={{ color: "#a89684", fontSize: 10.5 }}>后台手动录入</div>}
                </td>
                <td><span className={`pill ${s.cls}`}>{s.label}</span></td>
                <td>
                  <OrderFulfilment id={o.id} status={o.status}
                    pickedUpAt={o.picked_up_at ?? null} note={o.admin_note ?? null} />
                  {manual && <div style={{ marginTop: 6 }}><ManualOrderDelete id={o.id} /></div>}
                </td>
                <td className="num">{formatCents(o.total_cents)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default async function OrdersAdmin() {
  await requireAdmin();
  const db = serviceClient();
  const [orders, batchRows, bakeable, products, flavours] = await Promise.all([
    getOrders(),
    db
      ? db.from("batches").select("id, name_zh, status, opens_at, closes_at")
          .order("opens_at", { ascending: false }).then((r) => (r.data ?? []) as BatchInfo[])
      : Promise.resolve(BATCHES as BatchInfo[]),
    getBakeableBatches(),
    getProducts(),
    getFlavours(),
  ]);
  // 手动加单能选的批次：开放中和已截单（还要烤、还要取货的），带时段和已成交数量
  const addable = (await Promise.all(bakeable.map((b) => getBatchById(b.id))))
    .filter((b): b is Batch => b !== null);

  // 一个批次一组，新的在前。批次被删掉了但订单还在的，归到最后的「其他」
  const groups: { batch: BatchInfo | null; orders: typeof orders }[] = batchRows
    .map((b) => ({ batch: b, orders: orders.filter((o) => o.batch_id === b.id) }));
  const known = new Set(batchRows.map((b) => b.id));
  const orphans = orders.filter((o) => !known.has(o.batch_id));
  if (orphans.length) groups.push({ batch: null, orders: orphans });

  return (
    <>
      <div className="admin-head">
        <div>
          <div className="section-index">orders</div>
          <h1>订单</h1>
          <p className="admin-sub">
            按批次分组。正在进行的批次（开放中、已截单待取货）默认展开，已完成和已取消的收起。每批只列付款成功的单，没付成的收在下面「未成交」里，点开能看。
          </p>
        </div>
        <span className="admin-sub">共 {orders.length} 单</span>
      </div>

      <ManualOrderForm batches={addable} products={products} flavours={flavours} />

      {groups.length === 0 && <p className="notice-box" style={{ marginTop: 26 }}>还没有批次。</p>}

      {groups.map(({ batch, orders: list }) => {
        const sold = list.filter((o) => SOLD.includes(o.status));
        const unsold = list.filter((o) => !SOLD.includes(o.status));
        const boxes = sold.reduce((n, o) => n + o.items.reduce((m, i) => m + i.quantity, 0), 0);
        const revenue = sold.reduce((n, o) => n + o.total_cents, 0);
        const pickedUp = sold.filter((o) => o.status === "picked_up").length;
        // 还在进行中的批次直接展开：开放中的在接单，已截单的还在备货和等取货
        const current = batch ? ["open", "closed"].includes(batch.status) : false;

        return (
          <details key={batch?.id ?? "orphans"} className="order-group" open={current}>
            <summary>
              <span className="order-group-name">{batch?.name_zh ?? "其他（批次已删除）"}</span>
              {batch && (
                <span className={`pill ${batch.status === "open" ? "pill-paid" : "pill-quiet"}`}>
                  {BATCH_STATUS[batch.status] ?? batch.status}
                </span>
              )}
              {batch && (
                <span className="order-group-meta">
                  {fmtDay(batch.opens_at, "zh")} – {fmtDay(batch.closes_at, "zh")}
                </span>
              )}
              <span className="order-group-stats">
                成交 {sold.length} 单 · {boxes} 盒 · {formatCents(revenue)} · 已取 {pickedUp}/{sold.length}
                {list.length > sold.length && `　另有 ${list.length - sold.length} 单未成交`}
              </span>
            </summary>

            {list.length === 0 ? (
              <p className="admin-sub" style={{ margin: "4px 0 10px" }}>这一批还没有订单。</p>
            ) : (
              <>
                {sold.length === 0
                  ? <p className="admin-sub" style={{ margin: "4px 0 10px" }}>这一批还没有付款成功的订单。</p>
                  : <OrderTable list={sold} />}
                {/* 待付款、过期、取消、退款的默认收起 */}
                {unsold.length > 0 && (
                  <details className="order-subgroup">
                    <summary>未成交 {unsold.length} 单（待付款、已过期、已取消、已退款）</summary>
                    <OrderTable list={unsold} />
                  </details>
                )}
              </>
            )}
          </details>
        );
      })}
    </>
  );
}
