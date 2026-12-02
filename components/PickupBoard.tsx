"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { formatCents } from "@/lib/money";
import { itemLabel } from "@/lib/order-label";
import { fmtTime, fmtTimeRange } from "@/lib/time";
import type { Order } from "@/lib/types";

type Slot = { id: string; starts_at: string; ends_at: string };
type Status = "paid" | "packed" | "picked_up" | "no_show";
type Filter = "all" | "waiting" | "done" | "no_show";

/** 取货核对单用到的订单字段 */
export type PickupOrder = Pick<
  Order,
  "id" | "order_no" | "contact_name" | "contact_phone" | "slot_id" | "total_cents" | "gift_message" | "items"
> & { status: Status; admin_note: string | null; picked_up_at: string | null };

/**
 * 取货核对单。取货当天在手机上用：顾客报名字或手机尾号 → 搜到 → 点「已取货」。
 *
 * 点了立刻变，再去存库：门口排着队，不能每点一下等一秒。
 * 存失败会改回去并提示，不会出现页面上显示取了、库里其实没记上。
 */
export function PickupBoard({ orders: initial, slots }: { orders: PickupOrder[]; slots: Slot[] }) {
  const [orders, setOrders] = useState(initial);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [error, setError] = useState<string | null>(null);

  const count = (f: (o: PickupOrder) => boolean) => orders.filter(f).length;
  const waiting = count((o) => o.status === "paid" || o.status === "packed");
  const done = count((o) => o.status === "picked_up");
  const noShow = count((o) => o.status === "no_show");

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const digits = needle.replace(/\D/g, "");
    return orders.filter((o) => {
      if (filter === "waiting" && !(o.status === "paid" || o.status === "packed")) return false;
      if (filter === "done" && o.status !== "picked_up") return false;
      if (filter === "no_show" && o.status !== "no_show") return false;
      if (!needle) return true;
      // 名字、订单号按文字找；手机号只比数字，顾客报「尾号 0142」也能找到
      return o.contact_name.toLowerCase().includes(needle)
        || o.order_no.toLowerCase().includes(needle)
        || (digits.length >= 3 && o.contact_phone.replace(/\D/g, "").includes(digits));
    });
  }, [orders, q, filter]);

  async function save(id: string, patch: { status?: Status; admin_note?: string | null }) {
    const before = orders.find((o) => o.id === id);
    if (!before) return;
    setError(null);
    setOrders((list) => list.map((o) => o.id === id ? {
      ...o, ...patch,
      ...(patch.status
        ? { picked_up_at: patch.status === "picked_up" ? new Date().toISOString() : null }
        : {}),
    } : o));
    try {
      const res = await fetch("/api/admin/orders", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, ...patch }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "保存失败");
    } catch (e) {
      // 没存上就改回去，页面和库保持一致
      setOrders((list) => list.map((o) => (o.id === id ? before : o)));
      setError(`${before.contact_name}（${before.order_no}）没有保存成功：${e instanceof Error ? e.message : "保存失败"}`);
    }
  }

  // 按取货时段分组；没选时段的归到最后
  const groups = [
    ...[...slots].sort((a, b) => a.starts_at.localeCompare(b.starts_at))
      .map((s) => ({ key: s.id, label: fmtTimeRange(s.starts_at, s.ends_at, "zh"), list: shown.filter((o) => o.slot_id === s.id) })),
    { key: "none", label: "未选时段", list: shown.filter((o) => !o.slot_id || !slots.some((s) => s.id === o.slot_id)) },
  ].filter((g) => g.list.length > 0);

  const TABS: [Filter, string, number][] = [
    ["all", "全部", orders.length], ["waiting", "待取", waiting],
    ["done", "已取", done], ["no_show", "没来", noShow],
  ];

  return (
    <div className="pickup">
      <div className="pickup-bar">
        <div className="pickup-progress" role="progressbar" aria-valuemin={0}
          aria-valuemax={orders.length} aria-valuenow={done}>
          <div style={{ width: orders.length ? `${(done / orders.length) * 100}%` : 0 }} />
        </div>
        <div className="pickup-search">
          <Search size={16} />
          <input className="field" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search"
            placeholder="搜名字、手机尾号或订单号" autoComplete="off" autoCorrect="off" spellCheck={false} />
          {q && <button type="button" className="link-btn" onClick={() => setQ("")}>清空</button>}
        </div>
        <div className="pickup-tabs" role="tablist">
          {TABS.map(([key, label, n]) => (
            <button key={key} type="button" role="tab" aria-selected={filter === key}
              className={`pay-method ${filter === key ? "is-on" : ""}`} onClick={() => setFilter(key)}>
              {label} {n}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="alert" role="alert">{error}</p>}

      {orders.length === 0 && <p className="notice-box" style={{ marginTop: 20 }}>这一批还没有已付款的订单。</p>}
      {orders.length > 0 && groups.length === 0 && (
        <p className="admin-sub" style={{ marginTop: 20 }}>没有符合的订单。换个关键词，或者切回「全部」。</p>
      )}

      {groups.map((g) => (
        <section key={g.key} className="pickup-group">
          <h2>
            {g.label}
            <span>{g.list.filter((o) => o.status === "picked_up").length} / {g.list.length} 已取</span>
          </h2>
          {g.list.map((o) => <PickupCard key={o.id} order={o} onSave={save} />)}
        </section>
      ))}
    </div>
  );
}

function PickupCard({
  order: o, onSave,
}: {
  order: PickupOrder;
  onSave: (id: string, patch: { status?: Status; admin_note?: string | null }) => void;
}) {
  const [note, setNote] = useState(o.admin_note ?? "");
  const [noteOpen, setNoteOpen] = useState(!!o.admin_note);
  const picked = o.status === "picked_up";
  const missed = o.status === "no_show";
  const boxes = o.items.reduce((n, i) => n + i.quantity, 0);

  function commitNote() {
    const next = note.trim();
    if (next !== (o.admin_note ?? "")) onSave(o.id, { admin_note: next || null });
  }

  return (
    <article className={`pickup-card ${picked ? "is-done" : ""} ${missed ? "is-missed" : ""}`}>
      <div className="pickup-who">
        <div className="pickup-name">{o.contact_name || "（没留名字）"}</div>
        <div className="pickup-meta">
          {o.contact_phone && <a href={`tel:${o.contact_phone}`}>{o.contact_phone}</a>}
          <span>{o.order_no}</span>
          <span>{boxes} 盒 · {formatCents(o.total_cents)}</span>
        </div>
        <ul className="pickup-items">
          {o.items.map((i, n) => <li key={n}>{itemLabel(i)} × {i.quantity}</li>)}
        </ul>
        {o.gift_message && <div className="pickup-gift">礼品留言：{o.gift_message}</div>}

        {noteOpen ? (
          <input className="field pickup-note" value={note} maxLength={500}
            placeholder="备注：代取人、晚到、少给一盒下次补…"
            onChange={(e) => setNote(e.target.value)} onBlur={commitNote}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
        ) : (
          <button type="button" className="link-btn pickup-add-note" onClick={() => setNoteOpen(true)}>
            ＋ 加备注
          </button>
        )}
      </div>

      <div className="pickup-actions">
        {picked ? (
          <>
            <div className="pickup-state">
              ✓ 已取货{o.picked_up_at ? ` · ${fmtTime(o.picked_up_at, "zh")}` : ""}
            </div>
            <button type="button" className="link-btn" onClick={() => onSave(o.id, { status: "paid" })}>撤销</button>
          </>
        ) : missed ? (
          <>
            <div className="pickup-state">没来取</div>
            <button type="button" className="pickup-main" onClick={() => onSave(o.id, { status: "picked_up" })}>
              后来取了
            </button>
            <button type="button" className="link-btn" onClick={() => onSave(o.id, { status: "paid" })}>撤销</button>
          </>
        ) : (
          <>
            <button type="button" className="pickup-main" onClick={() => onSave(o.id, { status: "picked_up" })}>
              ✓ 已取货
            </button>
            <div className="pickup-minor">
              <button type="button" className="link-btn"
                onClick={() => onSave(o.id, { status: o.status === "packed" ? "paid" : "packed" })}>
                {o.status === "packed" ? "✓ 已打包" : "标记已打包"}
              </button>
              <button type="button" className="link-btn" onClick={() => onSave(o.id, { status: "no_show" })}>
                没来取
              </button>
            </div>
          </>
        )}
      </div>
    </article>
  );
}
