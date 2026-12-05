"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ImageField } from "./ImageField";
import type { Flavour } from "@/lib/types";
import { DeleteButton } from "./DeleteButton";

const COLS = 5;

function FlavourForm({
  flavour, onDone, onCancel,
}: { flavour?: Flavour; onDone: () => void; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [nameZh, setNameZh] = useState(flavour?.name_zh ?? "");
  const [nameEn, setNameEn] = useState(flavour?.name_en ?? "");
  const [descZh, setDescZh] = useState(flavour?.desc_zh ?? "");
  const [descEn, setDescEn] = useState(flavour?.desc_en ?? "");
  const [image, setImage] = useState<string | null>(flavour?.image_url ?? null);
  const [active, setActive] = useState(flavour?.active ?? true);
  const [isMix, setIsMix] = useState(flavour?.is_mix ?? false);
  const [sort, setSort] = useState(flavour?.sort_order != null ? String(flavour.sort_order) : "");

  async function save() {
    if (!nameZh.trim() || !nameEn.trim()) { setMsg("中英文名称都要填"); return; }
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/admin/flavours", {
        method: flavour ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(flavour ? { id: flavour.id } : {}),
          name_zh: nameZh.trim(), name_en: nameEn.trim(),
          desc_zh: descZh.trim() || null, desc_en: descEn.trim() || null,
          image_url: image, active,
          // 迁移 015 之前口味上没有 is_mix，没勾也没改过就不传，免得普通口味存不了
          ...(isMix || flavour?.is_mix !== undefined ? { is_mix: isMix } : {}),
          ...(sort.trim() ? { sort_order: parseInt(sort, 10) } : {}),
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
        <span>口味名（中）</span>
        <input className="field" value={nameZh} placeholder="如：桂花乌龙"
          onChange={(e) => setNameZh(e.target.value)} />
      </label>
      <label>
        <span>口味名（英）</span>
        <input className="field" value={nameEn} placeholder="e.g. Osmanthus Oolong"
          onChange={(e) => setNameEn(e.target.value)} />
      </label>
      <label>
        <span>排序（小的在前）</span>
        <input className="field" inputMode="numeric" value={sort} placeholder="留空排最后"
          onChange={(e) => setSort(e.target.value.replace(/\D/g, ""))} />
      </label>
      <label style={{ gridColumn: "1 / -1" }}>
        <span>描述（中）</span>
        <textarea className="field" rows={2} value={descZh} maxLength={300}
          onChange={(e) => setDescZh(e.target.value)} />
      </label>
      <label style={{ gridColumn: "1 / -1" }}>
        <span>描述（英）</span>
        <textarea className="field" rows={2} value={descEn} maxLength={300}
          onChange={(e) => setDescEn(e.target.value)} />
      </label>
      <div style={{ gridColumn: "1 / -1" }}>
        <ImageField value={image} onChange={setImage} folder="flavours" label="口味图（首页口味卡片用）" />
      </div>
      <label className="variant-check">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
        <span>上架中（下架后建批次时不能再选，已经选了它的批次前台也不再显示）</span>
      </label>
      <label className="variant-check">
        <input type="checkbox" checked={isMix} onChange={(e) => setIsMix(e.target.checked)} />
        <span>这是混装：一盒里按这一期勾选的其他口味平分（两个口味就是一半一半）。批次里勾上它才会卖，其他口味少于两个时自动不显示</span>
      </label>

      <div className="variant-actions">
        <button type="button" className="admin-btn" onClick={save} disabled={busy}>
          {busy ? "保存中…" : flavour ? "保存" : "新增口味"}
        </button>
        <button type="button" className="link-btn" onClick={onCancel} disabled={busy}>取消</button>
        {flavour && <DeleteButton endpoint="/api/admin/flavours" id={flavour.id} onDone={onDone} label="删除口味" />}
      </div>
      {msg && <p className="variant-msg">{msg}</p>}
    </div>
  );
}

function FlavourRow({ flavour }: { flavour: Flavour }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <tr className="row-editing">
        <td colSpan={COLS}>
          <FlavourForm flavour={flavour}
            onDone={() => { setEditing(false); router.refresh(); }}
            onCancel={() => setEditing(false)} />
        </td>
      </tr>
    );
  }
  return (
    <tr>
      <td style={{ width: 64 }}>
        {flavour.image_url
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={flavour.image_url} alt="" className="image-thumb image-thumb-sm" />
          : <div className="image-thumb image-thumb-sm image-thumb-empty">无图</div>}
      </td>
      <td>
        {flavour.name_zh}
        {flavour.is_mix && <span className="pill pill-quiet" style={{ marginLeft: 8 }}>混装</span>}
        <div style={{ color: "#826b5a", fontSize: 12 }}>{flavour.name_en}</div>
      </td>
      <td style={{ color: "#6c5042", fontSize: 12.5, maxWidth: 360 }}>{flavour.desc_zh || "—"}</td>
      <td>
        {(flavour.active ?? true)
          ? <span className="pill pill-paid">上架中</span>
          : <span className="pill pill-quiet">已下架</span>}
      </td>
      <td className="num">
        <button type="button" className="link-btn" onClick={() => setEditing(true)}>编辑</button>
      </td>
    </tr>
  );
}

/** 口味库：列表、原地编辑、新增 */
export function FlavourManager({ flavours }: { flavours: Flavour[] }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);

  return (
    <div className="table-scroll" style={{ marginTop: 16 }}>
      <table className="admin-table">
        <thead>
          <tr><th>图</th><th>口味</th><th>描述</th><th>状态</th><th className="num" /></tr>
        </thead>
        <tbody>
          {flavours.map((f) => <FlavourRow key={f.id} flavour={f} />)}
          {adding ? (
            <tr className="row-editing">
              <td colSpan={COLS}>
                <FlavourForm
                  onDone={() => { setAdding(false); router.refresh(); }}
                  onCancel={() => setAdding(false)} />
              </td>
            </tr>
          ) : (
            <tr>
              <td colSpan={COLS}>
                <button type="button" className="link-btn" onClick={() => setAdding(true)}>＋ 新增口味</button>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
