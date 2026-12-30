"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatCents } from "@/lib/money";
import { fmtTime } from "@/lib/time";
import { MARKET_METHOD_LABEL, type MarketSale } from "@/lib/market";

const STATUS: Partial<Record<MarketSale["status"], string>> = { pending: "等待付款", void: "已作废", refunded: "已退款" };

/** 每一笔的流水。记错了可以作废，作废的留着但不计入合计 */
export function MarketSales({ sales }: { sales: MarketSale[] }) {
  const router = useRouter();
  const [armed, setArmed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function act(id: string, action: "check" | "void") {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/admin/market/sales", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      const data = await res.json();
      if (!res.ok) setErr(data.error ?? "操作失败");
      else if (action === "check" && data.status === "pending") setErr("这笔还没有付款。");
    } catch {
      setErr("网络断了，请重试。");
    } finally {
      setBusy(false);
      setArmed(null);
      router.refresh();
    }
  }

  if (!sales.length) return <p className="admin-sub">还没有记录。</p>;
  return (
    <>
      {err && <p className="mk-err" role="alert">{err}</p>}
      <div className="table-scroll">
        <table className="admin-table">
          <thead><tr><th>时间</th><th>内容</th><th>收款</th><th className="num">金额</th><th /></tr></thead>
          <tbody>
            {sales.map((s) => {
              const off = s.status === "void" || s.status === "refunded";
              return (
                <tr key={s.id} className={off ? "mk-row-off" : ""}>
                  <td>{fmtTime(s.created_at, "zh")}</td>
                  <td>{s.items.map((i) => `${i.name} ×${i.count}`).join("、")}</td>
                  <td>{MARKET_METHOD_LABEL[s.method]}</td>
                  <td className="num">{formatCents(s.total_cents)}</td>
                  <td>
                    {STATUS[s.status] && <span className="pill pill-quiet">{STATUS[s.status]}</span>}{" "}
                    {s.status === "pending" && (
                      <button type="button" className="link-btn" disabled={busy} onClick={() => act(s.id, "check")}>查到账</button>
                    )}{" "}
                    {!off && (
                      <button type="button" className="link-btn" disabled={busy}
                        onClick={() => (armed === s.id ? act(s.id, "void") : setArmed(s.id))}>
                        {armed === s.id ? "确定作废？" : "作废"}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
