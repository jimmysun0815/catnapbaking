"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BatchFlavours } from "./BatchFlavours";
import { BatchStatusButtons } from "./BatchStatusButtons";
import { DeleteButton } from "./DeleteButton";
import { fmtDateTime, toShopWall } from "@/lib/time";
import type { Flavour } from "@/lib/types";

export type AdminBatch = {
  id: string; name_zh: string; name_en: string; status: string;
  opens_at: string; closes_at: string; capacity_boxes: number;
  pickup_address: string; pickup_note_zh: string | null; pickup_note_en: string | null;
  slots: { id: string; starts_at: string; ends_at: string; max_orders: number }[];
  flavour_ids: string[];
};

/** 开放中批次的角色和预订链接（完整网址） */
export type BatchLink = { role: "main" | "ahead"; zh: string; en: string };

/** 复制链接，复制后按钮上显示「已复制」 */
function CopyLink({ url, label }: { url: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="link-btn" title={url}
      onClick={async () => {
        try { await navigator.clipboard.writeText(url); setDone(true); setTimeout(() => setDone(false), 1500); }
        catch { window.prompt("复制这个链接", url); }
      }}>
      {done ? "已复制" : label}
    </button>
  );
}

const STATUS_LABEL: Record<string, string> = {
  draft: "草稿", open: "开放中", closed: "已截单", completed: "已完成", cancelled: "已取消",
};

/** 表格列数。编辑表单要横跨整行 */
const COLS = 8;

type SlotDraft = { id?: string; starts: string; ends: string; max: string };

/** datetime-local 的值加上若干分钟，仍然是 datetime-local 的格式 */
function addMinutes(wall: string, minutes: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(wall);
  if (!m) return wall;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) + minutes * 60_000);
  return d.toISOString().slice(0, 16);
}

function BatchEditForm({ batch, onDone, onCancel }: {
  batch: AdminBatch; onDone: () => void; onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [nameZh, setNameZh] = useState(batch.name_zh);
  const [nameEn, setNameEn] = useState(batch.name_en);
  // 输入框里显示和填写的都是店铺当地时间，换算在服务端做
  const [opens, setOpens] = useState(toShopWall(batch.opens_at));
  const [closes, setCloses] = useState(toShopWall(batch.closes_at));
  const [capacity, setCapacity] = useState(String(batch.capacity_boxes));
  const [address, setAddress] = useState(batch.pickup_address);
  const [noteZh, setNoteZh] = useState(batch.pickup_note_zh ?? "");
  const [noteEn, setNoteEn] = useState(batch.pickup_note_en ?? "");
  const [slots, setSlots] = useState<SlotDraft[]>(
    [...batch.slots]
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
      .map((s) => ({
        id: s.id, starts: toShopWall(s.starts_at), ends: toShopWall(s.ends_at), max: String(s.max_orders),
      }))
  );

  const setSlot = (i: number, patch: Partial<SlotDraft>) =>
    setSlots((list) => list.map((s, n) => (n === i ? { ...s, ...patch } : s)));

  function addSlot() {
    setSlots((list) => {
      const last = list[list.length - 1];
      // 接在最后一个时段后面，时长和上限照抄，省得每格重填
      if (last?.ends) {
        const mins = Math.max(15, Math.round(
          (new Date(last.ends + ":00Z").getTime() - new Date(last.starts + ":00Z").getTime()) / 60_000
        ) || 60);
        return [...list, { starts: last.ends, ends: addMinutes(last.ends, mins), max: last.max }];
      }
      return [...list, { starts: closes, ends: addMinutes(closes, 60), max: "12" }];
    });
  }

  async function save() {
    const cap = parseInt(capacity, 10);
    if (!nameZh.trim() || !nameEn.trim()) { setMsg("中英文名称都要填"); return; }
    if (!Number.isInteger(cap) || cap < 1) { setMsg("总产能填写有误"); return; }
    if (!opens || !closes) { setMsg("开单和截单时间都要填"); return; }
    if (slots.length === 0) { setMsg("至少要有一个自取时段"); return; }
    for (const s of slots) {
      if (!s.starts || !s.ends) { setMsg("每个自取时段的开始和结束时间都要填"); return; }
      const n = parseInt(s.max, 10);
      if (!Number.isInteger(n) || n < 1) { setMsg("每个时段的上限至少是 1"); return; }
    }

    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/admin/batches", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: batch.id,
          details: {
            name_zh: nameZh.trim(), name_en: nameEn.trim(),
            opens_at: opens, closes_at: closes, capacity_boxes: cap,
            pickup_address: address.trim(),
            pickup_note_zh: noteZh.trim() || null, pickup_note_en: noteEn.trim() || null,
          },
          slots: slots.map((s) => ({
            ...(s.id ? { id: s.id } : {}),
            starts_at: s.starts, ends_at: s.ends, max_orders: parseInt(s.max, 10),
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "保存失败");
      onDone();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="variant-form">
      <label>
        <span>中文名称</span>
        <input className="field" value={nameZh} onChange={(e) => setNameZh(e.target.value)} />
      </label>
      <label>
        <span>英文名称</span>
        <input className="field" value={nameEn} onChange={(e) => setNameEn(e.target.value)} />
      </label>
      <label>
        <span>开单时间</span>
        <input className="field" type="datetime-local" value={opens}
          onChange={(e) => setOpens(e.target.value)} />
      </label>
      <label>
        <span>截单时间</span>
        <input className="field" type="datetime-local" value={closes}
          onChange={(e) => setCloses(e.target.value)} />
      </label>
      <label>
        <span>总产能（盒）</span>
        <input className="field" inputMode="numeric" value={capacity}
          onChange={(e) => setCapacity(e.target.value.replace(/\D/g, ""))} />
      </label>
      <label style={{ gridColumn: "1 / -1" }}>
        <span>自取地点</span>
        <input className="field" value={address} onChange={(e) => setAddress(e.target.value)} />
      </label>
      <label style={{ gridColumn: "1 / -1" }}>
        <span>取货说明（中，显示在下单页底部和邮件里）</span>
        <textarea className="field" rows={2} value={noteZh} maxLength={300}
          onChange={(e) => setNoteZh(e.target.value)} />
      </label>
      <label style={{ gridColumn: "1 / -1" }}>
        <span>取货说明（英）</span>
        <textarea className="field" rows={2} value={noteEn} maxLength={300}
          onChange={(e) => setNoteEn(e.target.value)} />
      </label>

      <div style={{ gridColumn: "1 / -1" }}>
        <span className="image-field-label">自取时段</span>
        <div className="slot-edit-list">
          {slots.map((s, i) => (
            <div className="slot-edit-row" key={s.id ?? `new-${i}`}>
              <input className="field" type="datetime-local" value={s.starts} aria-label="开始时间"
                onChange={(e) => setSlot(i, { starts: e.target.value })} />
              <span>至</span>
              <input className="field" type="datetime-local" value={s.ends} aria-label="结束时间"
                onChange={(e) => setSlot(i, { ends: e.target.value })} />
              <input className="field slot-edit-max" inputMode="numeric" value={s.max} aria-label="上限（单）"
                onChange={(e) => setSlot(i, { max: e.target.value.replace(/\D/g, "") })} />
              <span>单</span>
              <button type="button" className="link-btn" disabled={busy || slots.length === 1}
                onClick={() => setSlots((list) => list.filter((_, n) => n !== i))}>
                移除
              </button>
            </div>
          ))}
        </div>
        <button type="button" className="link-btn" onClick={addSlot} disabled={busy} style={{ marginTop: 10 }}>
          ＋ 加一个时段
        </button>
        <p className="variant-hint" style={{ margin: "10px 0 0" }}>
          所有时间按温哥华时间。已经有订单约了的时段不能移除，可以把上限调小。
          产能改小不会取消已有订单，只是不再接新单。
        </p>
      </div>

      <div className="variant-actions">
        <button type="button" className="admin-btn" onClick={save} disabled={busy}>
          {busy ? "保存中…" : "保存"}
        </button>
        <button type="button" className="link-btn" onClick={onCancel} disabled={busy}>取消</button>
        <DeleteButton endpoint="/api/admin/batches" id={batch.id} onDone={onDone} label="删除批次" />
      </div>
      {msg && <p className="variant-msg">{msg}</p>}
    </div>
  );
}

/** 批次列表的一行，点「编辑」原地展开成表单 */
export function BatchRow({ batch, flavours, link = null }: { batch: AdminBatch; flavours: Flavour[]; link?: BatchLink | null }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);

  return (
    <>
      <tr>
        <td>
          {batch.name_zh}
          <div style={{ color: "#826b5a", fontSize: 12 }}>{batch.name_en}</div>
        </td>
        <td>
          <span className={`pill ${batch.status === "open" ? "pill-paid" : "pill-quiet"}`}>
            {STATUS_LABEL[batch.status] ?? batch.status}
          </span>
          {link && (
            <div className="batch-link">
              <span className={`batch-role ${link.role === "main" ? "is-main" : ""}`}>
                {link.role === "main" ? "本周 · 网站默认" : "提前预订"}
              </span>
              <div className="batch-link-copy">
                <CopyLink url={link.zh} label="复制预订链接" />
                <CopyLink url={link.en} label="英文" />
              </div>
            </div>
          )}
        </td>
        <td>{fmtDateTime(batch.opens_at, "zh")}</td>
        <td>{fmtDateTime(batch.closes_at, "zh")}</td>
        <td className="num">{batch.capacity_boxes}</td>
        <td className="num">{batch.slots.length}</td>
        <td>
          <BatchFlavours batchId={batch.id} flavours={flavours} selected={batch.flavour_ids} />
        </td>
        <td>
          <div style={{ alignItems: "center", display: "flex", gap: 12 }}>
            <BatchStatusButtons id={batch.id} status={batch.status} />
            <button type="button" className="link-btn" onClick={() => setEditing((v) => !v)}>
              {editing ? "收起" : "编辑"}
            </button>
          </div>
        </td>
      </tr>
      {editing && (
        <tr className="row-editing">
          <td colSpan={COLS}>
            <BatchEditForm batch={batch}
              onDone={() => { setEditing(false); router.refresh(); }}
              onCancel={() => setEditing(false)} />
          </td>
        </tr>
      )}
    </>
  );
}
