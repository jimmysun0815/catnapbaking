"use client";

import { useState } from "react";
import { fmtTime } from "@/lib/time";

/**
 * 订单页每一行的「已取货」开关和备注。
 *
 * 点了立刻翻过去再存库，存失败就翻回来并提示 ——
 * 不会出现页面上显示取了、库里其实没记上。
 * 只对已付款的单出现：没付款、已过期、已退款的单没有取货这回事。
 */
export function OrderFulfilment({
  id, status, pickedUpAt, note,
}: { id: string; status: string; pickedUpAt: string | null; note: string | null }) {
  const [picked, setPicked] = useState(status === "picked_up");
  const [at, setAt] = useState(pickedUpAt);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(note ?? "");
  const [draft, setDraft] = useState(note ?? "");
  const [noteOpen, setNoteOpen] = useState(!!note);
  const [msg, setMsg] = useState<string | null>(null);

  async function patch(body: Record<string, unknown>) {
    const res = await fetch("/api/admin/orders", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, ...body }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? "保存失败");
  }

  async function toggle() {
    const next = !picked;
    const before = { picked, at };
    setPicked(next); setAt(next ? new Date().toISOString() : null);
    setBusy(true); setMsg(null);
    try {
      // 关掉就回到「已付款」，等于撤销
      await patch({ status: next ? "picked_up" : "paid" });
    } catch (e) {
      setPicked(before.picked); setAt(before.at);
      setMsg(e instanceof Error ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  async function saveNote() {
    const next = draft.trim();
    if (next === saved) return;
    setMsg(null);
    try {
      await patch({ admin_note: next || null });
      setSaved(next);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "备注没保存上");
    }
  }

  if (!["paid", "packed", "picked_up", "no_show"].includes(status)) {
    return <span style={{ color: "#a89684" }}>—</span>;
  }

  return (
    <div className="fulfil">
      <button type="button" role="switch" aria-checked={picked} className="fulfil-switch"
        onClick={toggle} disabled={busy}>
        <span className="fulfil-track" aria-hidden="true" />
        {picked ? "已取货" : "未取货"}
      </button>
      {picked && at && <span className="fulfil-time">{fmtTime(at, "zh")} 取走</span>}

      {noteOpen ? (
        <input className="field fulfil-note" value={draft} maxLength={500}
          placeholder="备注：代取、晚到…"
          onChange={(e) => setDraft(e.target.value)} onBlur={saveNote}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      ) : (
        <button type="button" className="link-btn fulfil-add" onClick={() => setNoteOpen(true)}>＋ 备注</button>
      )}
      {msg && <span className="variant-msg">{msg}</span>}
    </div>
  );
}
