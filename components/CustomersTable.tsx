"use client";

import { Fragment, useMemo, useState } from "react";
import { formatCents } from "@/lib/money";

export type CustomerRow = {
  id: string; email: string; name: string | null; phone: string | null; locale: string; isAdmin: boolean;
  registeredAt: string; lastSignInAt: string | null; provider: string | null;
  paidOrders: number; boxes: number; spentCents: number; lastPaidAt: string | null; unpaidOrders: number;
  subscription: "subscribed" | "unsubscribed" | "none"; subscribedAt: string | null; subSource: string | null;
  orders: { orderNo: string; status: string; totalCents: number; method: string | null; createdAt: string; boxes: number }[];
};

const FILTERS = [
  { key: "all", label: "全部" },
  { key: "buyers", label: "付过款" },
  { key: "never", label: "没付过款" },
  { key: "repeat", label: "回头客" },
  { key: "subscribed", label: "订阅中" },
  { key: "unsubscribed", label: "没订阅" },
] as const;
type FilterKey = typeof FILTERS[number]["key"];

const SORTS = [
  { key: "registered", label: "注册时间" },
  { key: "spent", label: "消费金额" },
  { key: "lastPaid", label: "最近购买" },
] as const;
type SortKey = typeof SORTS[number]["key"];

const STATUS: Record<string, [string, string]> = {
  pending: ["待付款", "pill-quiet"], paid: ["已付款", "pill-paid"], packed: ["已打包", "pill-paid"],
  picked_up: ["已取货", "pill-quiet"], no_show: ["未取货", "pill-warn"], refunded: ["已退款", "pill-warn"],
  expired: ["已过期", "pill-quiet"], cancelled: ["已取消", "pill-quiet"],
};
const METHOD: Record<string, string> = {
  card: "信用卡", alipay: "支付宝", wechat_pay: "微信支付", etransfer: "e-Transfer", cash: "现金", stripe: "Stripe",
};

const day = (iso: string | null) => iso
  ? new Date(iso).toLocaleDateString("zh-CN", { timeZone: "America/Vancouver", year: "2-digit", month: "numeric", day: "numeric" })
  : "—";
const dayTime = (iso: string) =>
  new Date(iso).toLocaleString("zh-CN", { timeZone: "America/Vancouver", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function CustomersTable({ rows }: { rows: CustomerRow[] }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [sort, setSort] = useState<SortKey>("registered");
  const [open, setOpen] = useState<string | null>(null);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (needle && ![r.email, r.name ?? "", r.phone ?? ""].some((v) => v.toLowerCase().includes(needle))) return false;
      switch (filter) {
        case "buyers": return r.paidOrders > 0;
        case "never": return r.paidOrders === 0;
        case "repeat": return r.paidOrders > 1;
        case "subscribed": return r.subscription === "subscribed";
        case "unsubscribed": return r.subscription !== "subscribed";
        default: return true;
      }
    });
    const t = (iso: string | null) => (iso ? new Date(iso).getTime() : 0);
    return [...list].sort((a, b) =>
      sort === "spent" ? b.spentCents - a.spentCents
        : sort === "lastPaid" ? t(b.lastPaidAt) - t(a.lastPaidAt)
          : t(b.registeredAt) - t(a.registeredAt));
  }, [rows, q, filter, sort]);

  return (
    <div className="cust">
      <div className="cust-tools">
        <input className="field cust-search" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="搜名字、邮箱、电话" type="search" />
        <div className="cust-chips" role="group" aria-label="筛选">
          {FILTERS.map((f) => (
            <button key={f.key} type="button" className={`cust-chip ${filter === f.key ? "is-on" : ""}`}
              onClick={() => setFilter(f.key)}>{f.label}</button>
          ))}
        </div>
        <label className="cust-sort">
          排序
          <select className="field" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </label>
      </div>

      <p className="admin-sub" style={{ margin: "0 0 8px" }}>共 {shown.length} 人</p>

      {shown.length === 0 ? (
        <p className="admin-sub">没有符合条件的用户。</p>
      ) : (
        <div className="table-scroll">
          <table className="admin-table cust-table" style={{ minWidth: 960 }}>
            <thead>
              <tr>
                <th>用户</th><th>注册 / 登录</th><th className="num">付款单数</th><th className="num">盒数</th>
                <th className="num">消费</th><th>最近购买</th><th>订阅</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const isOpen = open === r.id;
                return (
                  <Fragment key={r.id}>
                    <tr className={`cust-row ${isOpen ? "is-open" : ""}`} onClick={() => setOpen(isOpen ? null : r.id)}>
                      <td>
                        <div className="cust-name">
                          <span className="cust-caret">{isOpen ? "▾" : "▸"}</span>
                          {r.name ?? <span className="et-sub">（没填名字）</span>}
                          {r.isAdmin && <span className="pill pill-quiet">管理员</span>}
                        </div>
                        <div className="et-sub">{r.email}{r.phone ? ` · ${r.phone}` : ""}</div>
                      </td>
                      <td>
                        <div>{day(r.registeredAt)}</div>
                        <div className="et-sub">
                          {r.provider === "google" ? "Google" : r.provider === "email" ? "邮箱验证码" : "—"}
                          {r.lastSignInAt ? ` · 最近 ${day(r.lastSignInAt)}` : ""}
                        </div>
                      </td>
                      <td className="num">
                        <b>{r.paidOrders}</b>
                        {r.unpaidOrders > 0 && <div className="et-sub">未付 {r.unpaidOrders}</div>}
                      </td>
                      <td className="num">{r.boxes || "—"}</td>
                      <td className="num"><b>{r.spentCents ? formatCents(r.spentCents) : "—"}</b></td>
                      <td>{day(r.lastPaidAt)}</td>
                      <td>
                        {r.subscription === "subscribed"
                          ? <span className="pill pill-paid">订阅中</span>
                          : r.subscription === "unsubscribed"
                            ? <span className="pill pill-warn">已退订</span>
                            : <span className="pill pill-quiet">没订阅</span>}
                        {r.subscribedAt && r.subscription === "subscribed" && (
                          <div className="et-sub">{day(r.subscribedAt)}{r.subSource ? ` · ${r.subSource}` : ""}</div>
                        )}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="cust-detail">
                        <td colSpan={7}>
                          {r.orders.length === 0 ? (
                            <p className="admin-sub" style={{ margin: 0 }}>还没有下过单。</p>
                          ) : (
                            <table className="cust-orders">
                              <tbody>
                                {r.orders.map((o) => {
                                  const [label, cls] = STATUS[o.status] ?? [o.status, "pill-quiet"];
                                  return (
                                    <tr key={o.orderNo}>
                                      <td>{o.orderNo}</td>
                                      <td>{dayTime(o.createdAt)}</td>
                                      <td>{o.boxes} 盒</td>
                                      <td>{o.method ? METHOD[o.method] ?? o.method : "—"}</td>
                                      <td><span className={`pill ${cls}`}>{label}</span></td>
                                      <td className="num">{formatCents(o.totalCents)}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
