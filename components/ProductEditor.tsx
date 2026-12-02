"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ImageField } from "./ImageField";
import type { FlavourMode, Product } from "@/lib/types";
import { DeleteButton } from "./DeleteButton";

// 库里还留着 mix 这个值，但前台的做法是一样的（每盒一种口味，各选各的数量），界面上不再区分
const MODES: [FlavourMode, string][] = [
  ["single", "分口味：顾客按口味分别选几盒"],
  ["none", "不分口味：只选数量"],
];

/**
 * 商品的新增和编辑。平时收成一个按钮，点开是表单。
 * 规格（盒数、价格、促销）不在这里，在商品下面的规格表里逐行管理。
 */
export function ProductEditor({ product }: { product?: Product }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [nameZh, setNameZh] = useState(product?.name_zh ?? "");
  const [nameEn, setNameEn] = useState(product?.name_en ?? "");
  const [descZh, setDescZh] = useState(product?.desc_zh ?? "");
  const [descEn, setDescEn] = useState(product?.desc_en ?? "");
  const [image, setImage] = useState<string | null>(product?.image_url ?? null);
  const [mode, setMode] = useState<FlavourMode>(
    product ? (product.flavour_mode === "none" ? "none" : "single") : "single"
  );
  const [active, setActive] = useState(product?.active ?? true);
  const [sort, setSort] = useState(product?.sort_order != null ? String(product.sort_order) : "");

  async function save() {
    if (!nameZh.trim() || !nameEn.trim()) { setMsg("中英文名称都要填"); return; }
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/admin/products", {
        method: product ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(product ? { id: product.id } : {}),
          name_zh: nameZh.trim(), name_en: nameEn.trim(),
          desc_zh: descZh.trim() || null, desc_en: descEn.trim() || null,
          image_url: image, flavour_mode: mode, active,
          ...(sort.trim() ? { sort_order: parseInt(sort, 10) } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "保存失败");
      setOpen(false);
      if (!product) { setNameZh(""); setNameEn(""); setDescZh(""); setDescEn(""); setImage(null); }
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return product
      ? <button type="button" className="link-btn" onClick={() => setOpen(true)}>编辑商品信息</button>
      : <button type="button" className="admin-btn" onClick={() => setOpen(true)}>＋ 新增商品</button>;
  }

  return (
    <div className="variant-form editor-panel">
      <label>
        <span>商品名（中）</span>
        <input className="field" value={nameZh} placeholder="如：手工曲奇"
          onChange={(e) => setNameZh(e.target.value)} />
      </label>
      <label>
        <span>商品名（英）</span>
        <input className="field" value={nameEn} placeholder="e.g. Handmade Cookies"
          onChange={(e) => setNameEn(e.target.value)} />
      </label>
      <label>
        <span>口味</span>
        <select className="field" value={mode} onChange={(e) => setMode(e.target.value as FlavourMode)}>
          {MODES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
      </label>
      <label>
        <span>排序（小的在前）</span>
        <input className="field" inputMode="numeric" value={sort} placeholder="留空排最后"
          onChange={(e) => setSort(e.target.value.replace(/\D/g, ""))} />
      </label>
      <label style={{ gridColumn: "1 / -1" }}>
        <span>介绍（中）</span>
        <textarea className="field" rows={2} value={descZh} maxLength={400}
          onChange={(e) => setDescZh(e.target.value)} />
      </label>
      <label style={{ gridColumn: "1 / -1" }}>
        <span>介绍（英）</span>
        <textarea className="field" rows={2} value={descEn} maxLength={400}
          onChange={(e) => setDescEn(e.target.value)} />
      </label>
      <div style={{ gridColumn: "1 / -1" }}>
        <ImageField value={image} onChange={setImage} folder="products" label="商品主图（下单页展示）" />
      </div>
      <label className="variant-check">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
        <span>上架中（取消勾选则整个商品在前台隐藏）</span>
      </label>

      <div className="variant-actions">
        <button type="button" className="admin-btn" onClick={save} disabled={busy}>
          {busy ? "保存中…" : product ? "保存" : "新增商品"}
        </button>
        <button type="button" className="link-btn" onClick={() => setOpen(false)} disabled={busy}>取消</button>
        {product && (
          <DeleteButton endpoint="/api/admin/products" id={product.id} label="删除商品（连同它的规格）"
            onDone={() => { setOpen(false); router.refresh(); }} />
        )}
        {!product && <span className="variant-hint">建好之后再在它下面加规格和价格，没有规格的商品前台不显示。</span>}
      </div>
      {msg && <p className="variant-msg">{msg}</p>}
    </div>
  );
}
