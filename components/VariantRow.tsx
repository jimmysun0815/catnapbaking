"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatCents } from "@/lib/money";
import { saleStatus } from "@/lib/pricing";
import { fmtDateTime, toShopWall } from "@/lib/time";
import type { Flavour, Variant } from "@/lib/types";
import { DeleteButton } from "./DeleteButton";

/** 表格列数。编辑表单要横跨整行 */
const COLS = 7;

const toCents = (dollars: string) => Math.round(parseFloat(dollars) * 100);

/**
 * 规格表单，新增和编辑共用。
 * 价格在界面上用「元」，存库用「分」，转换只在这一处做。
 */
function VariantForm({
  variant, productId, flavours, onDone, onCancel,
}: {
  /** 有则编辑，无则新增 */
  variant?: Variant;
  productId?: string;
  /** 口味库里上架的口味，每个可以单独定价 */
  flavours: Flavour[];
  onDone: () => void;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [nameZh, setNameZh] = useState(variant?.name_zh ?? "");
  const [nameEn, setNameEn] = useState(variant?.name_en ?? "");
  const [count, setCount] = useState(variant ? String(variant.cookie_count) : "6");
  const [dollars, setDollars] = useState(variant ? (variant.price_cents / 100).toFixed(2) : "");
  const [active, setActive] = useState(variant?.active ?? true);
  const [sort, setSort] = useState(variant?.sort_order != null ? String(variant.sort_order) : "");

  // ---- 按口味定价：留空 = 按常规价卖 ----
  const initialFp = Object.fromEntries(flavours.map((f) => {
    const c = variant?.flavour_prices?.[f.id];
    return [f.id, c != null ? (c / 100).toFixed(2) : ""];
  }));
  const [fp, setFp] = useState<Record<string, string>>(initialFp);
  /** 只把改了的口味发给后端 */
  const fpChanges = () => {
    const out: Record<string, number | null> = {};
    for (const f of flavours) {
      const now = fp[f.id]?.trim() ? toCents(fp[f.id]) : null;
      const before = variant?.flavour_prices?.[f.id] ?? null;
      if (now !== before) out[f.id] = now;
    }
    return out;
  };

  // ---- 促销 ----
  const hadSale = variant?.sale_price_cents != null;
  const [saleOn, setSaleOn] = useState(hadSale);
  // 两种填法：直接填折后价，或填减掉百分之几。存库的永远是折后价
  const [saleMode, setSaleMode] = useState<"price" | "percent">("price");
  const [saleDollars, setSaleDollars] = useState(
    hadSale ? (variant!.sale_price_cents! / 100).toFixed(2) : ""
  );
  const [salePercent, setSalePercent] = useState("");
  const [saleStarts, setSaleStarts] = useState(toShopWall(variant?.sale_starts_at));
  const [saleEnds, setSaleEnds] = useState(toShopWall(variant?.sale_ends_at));

  const regularCents = toCents(dollars);
  const saleCents = saleMode === "price"
    ? toCents(saleDollars)
    : Math.round(regularCents * (1 - parseFloat(salePercent) / 100));
  const saleValid = Number.isFinite(saleCents) && Number.isFinite(regularCents)
    && saleCents >= 0 && saleCents < regularCents;
  const offPct = saleValid ? Math.round((1 - saleCents / regularCents) * 100) : 0;

  async function save() {
    if (!nameZh.trim() || !nameEn.trim()) { setMsg("中英文规格名都要填"); return; }
    if (!Number.isFinite(regularCents) || regularCents < 0) { setMsg("常规价填写有误"); return; }
    const n = parseInt(count, 10);
    if (!Number.isInteger(n) || n < 1) { setMsg("每盒块数填写有误"); return; }
    if (saleOn && !saleValid) { setMsg("促销价要低于常规价，请检查促销的填写"); return; }
    const flavourChanges = fpChanges();
    if (Object.values(flavourChanges).some((c) => c != null && !(Number.isFinite(c) && c >= 0))) {
      setMsg("口味价格填写有误"); return;
    }

    const sale = saleOn
      ? { price_cents: saleCents, starts_at: saleStarts || null, ends_at: saleEnds || null }
      : null;

    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/admin/variants", {
        method: variant ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(variant ? { id: variant.id } : { product_id: productId }),
          name_zh: nameZh.trim(), name_en: nameEn.trim(),
          cookie_count: n, price_cents: regularCents, active,
          ...(sort.trim() ? { sort_order: parseInt(sort, 10) } : {}),
          // 新增时没开促销就不传；编辑时传 null 表示取消促销
          ...(variant || sale ? { sale } : {}),
          ...(Object.keys(flavourChanges).length ? { flavour_prices: flavourChanges } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "保存失败");
      if (data.warning) { setMsg(data.warning); return; }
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
        <span>规格名（中）</span>
        <input className="field" value={nameZh} placeholder="如：6 个装"
          onChange={(e) => setNameZh(e.target.value)} />
      </label>
      <label>
        <span>规格名（英）</span>
        <input className="field" value={nameEn} placeholder="e.g. Box of 6"
          onChange={(e) => setNameEn(e.target.value)} />
      </label>
      <label>
        <span>每盒块数</span>
        <input className="field" inputMode="numeric" value={count}
          onChange={(e) => setCount(e.target.value.replace(/\D/g, ""))} />
      </label>
      <label>
        <span>常规价（加元）</span>
        <input className="field" inputMode="decimal" value={dollars} placeholder="26.00"
          onChange={(e) => setDollars(e.target.value.replace(/[^\d.]/g, ""))} />
      </label>
      <label>
        <span>排序（小的在前）</span>
        <input className="field" inputMode="numeric" value={sort} placeholder="留空排最后"
          onChange={(e) => setSort(e.target.value.replace(/\D/g, ""))} />
      </label>
      <label className="variant-check">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
        <span>上架中（取消勾选则前台不再显示）</span>
      </label>

      <label className="variant-check">
        <input type="checkbox" checked={saleOn} onChange={(e) => setSaleOn(e.target.checked)} />
        <span>做促销（前台显示划线原价和折后价）</span>
      </label>

      {saleOn && (
        <>
          <label>
            <span>促销填法</span>
            <select className="field" value={saleMode}
              onChange={(e) => setSaleMode(e.target.value as "price" | "percent")}>
              <option value="price">直接填折后价</option>
              <option value="percent">减百分之几</option>
            </select>
          </label>
          {saleMode === "price" ? (
            <label>
              <span>折后价（加元）</span>
              <input className="field" inputMode="decimal" value={saleDollars} placeholder="20.80"
                onChange={(e) => setSaleDollars(e.target.value.replace(/[^\d.]/g, ""))} />
            </label>
          ) : (
            <label>
              <span>减百分之几</span>
              <input className="field" inputMode="decimal" value={salePercent} placeholder="20"
                onChange={(e) => setSalePercent(e.target.value.replace(/[^\d.]/g, ""))} />
            </label>
          )}
          <label>
            <span>开始时间（留空 = 立刻）</span>
            <input className="field" type="datetime-local" value={saleStarts}
              onChange={(e) => setSaleStarts(e.target.value)} />
          </label>
          <label>
            <span>结束时间（留空 = 手动结束）</span>
            <input className="field" type="datetime-local" value={saleEnds}
              onChange={(e) => setSaleEnds(e.target.value)} />
          </label>
          <p className="variant-hint" style={{ gridColumn: "1 / -1", margin: 0 }}>
            {saleValid
              ? `顾客看到：原价 ${formatCents(regularCents)} 划线，现价 ${formatCents(saleCents)}，省 ${offPct}%（相当于 ${((100 - offPct) / 10).toFixed(1).replace(/\.0$/, "")} 折）。优惠码可以在折后价上再用。`
              : "填好常规价和促销后，这里会显示顾客看到的价格。"}
            {" "}起止时间按温哥华时间。
          </p>
        </>
      )}

      {flavours.length > 0 && (
        <div style={{ gridColumn: "1 / -1" }}>
          <p className="variant-hint" style={{ margin: "6px 0 10px" }}>
            各口味的价格（加元）。留空 = 按上面的常规价卖。顾客看到的就是这个价，不会显示「加价」。
            做促销或设批次价时，每个口味便宜同样多（比如常规价便宜 $6，抹茶也便宜 $6）。
          </p>
          <div className="variant-form" style={{ padding: 0, background: "none", border: 0 }}>
            {flavours.map((f) => (
              <label key={f.id}>
                <span>{f.name_zh}{f.is_mix && !f.name_zh.includes("混") ? "（混装）" : ""}</span>
                <input className="field" inputMode="decimal" value={fp[f.id] ?? ""}
                  placeholder={dollars ? `${dollars}（常规价）` : "按常规价"}
                  onChange={(e) => setFp((m) => ({ ...m, [f.id]: e.target.value.replace(/[^\d.]/g, "") }))} />
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="variant-actions">
        <button type="button" className="admin-btn" onClick={save} disabled={busy}>
          {busy ? "保存中…" : variant ? "保存" : "新增规格"}
        </button>
        <button type="button" className="link-btn" onClick={onCancel} disabled={busy}>取消</button>
        {variant && <DeleteButton endpoint="/api/admin/variants" id={variant.id} onDone={onDone} label="删除规格" />}
        {variant && variant.price_cents !== regularCents && (
          <span className="variant-hint">改价后只影响新订单，已下单的保留原价</span>
        )}
      </div>
      {msg && <p className="variant-msg">{msg}</p>}
    </div>
  );
}

/** 一行规格，点「编辑」原地展开成表单 */
export function VariantRow({
  variant, actualCents, flavours, flavourActual = [],
}: {
  variant: Variant;
  actualCents: number;
  flavours: Flavour[];
  /** 单独定了价的口味，顾客现在实际付多少（服务端按 lib/pricing.ts 算好） */
  flavourActual?: { name: string; cents: number }[];
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <tr className="row-editing">
        <td colSpan={COLS}>
          <VariantForm variant={variant} flavours={flavours}
            onDone={() => { setEditing(false); router.refresh(); }}
            onCancel={() => setEditing(false)} />
        </td>
      </tr>
    );
  }

  const status = saleStatus(variant);
  const sale = variant.sale_price_cents;
  const differs = actualCents !== variant.price_cents;
  // 实际价不是常规价也不是促销价，说明被批次专属价覆盖了
  const batchOverride = differs && !(status === "active" && actualCents === sale);

  return (
    <tr>
      <td>
        {variant.name_zh}
        <div style={{ color: "#826b5a", fontSize: 12 }}>{variant.name_en}</div>
        {(variant.active ?? true) ? null : <span className="pill pill-quiet">已下架</span>}
      </td>
      <td style={{ color: "#826b5a", fontSize: 12 }}>{variant.sku}</td>
      <td className="num">{variant.cookie_count}</td>
      <td className="num">{formatCents(variant.price_cents)}</td>
      <td>
        {status === "none" || sale == null ? <span style={{ color: "#a89684" }}>—</span> : (
          <>
            <span style={{ color: status === "active" ? "#b65f3e" : "#826b5a" }}>
              {formatCents(sale)} · 省 {Math.round((1 - sale / variant.price_cents) * 100)}%
            </span>
            <div style={{ color: "#826b5a", fontSize: 11.5 }}>
              {status === "active" && (variant.sale_ends_at
                ? `进行中，至 ${fmtDateTime(variant.sale_ends_at, "zh")}` : "进行中，未设结束时间")}
              {status === "scheduled" && `${fmtDateTime(variant.sale_starts_at!, "zh")} 开始`}
              {status === "ended" && "已结束"}
            </div>
          </>
        )}
      </td>
      <td className="num" style={differs ? { color: "#b65f3e" } : undefined}>
        {formatCents(actualCents)}{batchOverride && " ·批次价"}
        {flavourActual.map((f) => (
          <div key={f.name} style={{ color: "#826b5a", fontSize: 12 }}>{f.name} {formatCents(f.cents)}</div>
        ))}
      </td>
      <td className="num">
        <button type="button" className="link-btn" onClick={() => setEditing(true)}>编辑</button>
      </td>
    </tr>
  );
}

/** 表格最后一行：新增规格 */
export function NewVariantRow({ productId, flavours }: { productId: string; flavours: Flavour[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <tr>
        <td colSpan={COLS}>
          <button type="button" className="link-btn" onClick={() => setOpen(true)}>＋ 新增规格</button>
        </td>
      </tr>
    );
  }
  return (
    <tr className="row-editing">
      <td colSpan={COLS}>
        <VariantForm productId={productId} flavours={flavours}
          onDone={() => { setOpen(false); router.refresh(); }}
          onCancel={() => setOpen(false)} />
      </td>
    </tr>
  );
}
