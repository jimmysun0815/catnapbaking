"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { formatCents } from "@/lib/money";
import { effectivePrice } from "@/lib/pricing";
import { offeredFlavours, lineKey } from "@/lib/mix";
import { fmtPickup, PICKUP_LATER, PICKUP_LATER_LABEL } from "@/lib/pickup";
import type { Batch, Flavour, Product } from "@/lib/types";

const METHODS = [
  { value: "cash", label: "现金" },
  { value: "etransfer", label: "e-Transfer" },
  { value: "wechat_transfer", label: "微信转账" },
  { value: "other", label: "其他" },
] as const;

const CHANNELS = [
  { value: "wechat", label: "微信群 / 微信私聊" },
  { value: "b2b", label: "企业礼盒" },
  { value: "platform", label: "平台" },
  { value: "web", label: "网站" },
] as const;

const BATCH_STATUS: Record<string, string> = { open: "开放中", closed: "已截单" };

/** 加元字符串 → 分。空或不合法返回 null */
function toCents(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

/**
 * 后台「手动添加订单」：现金、线下转账的顾客由店主录进来。
 * 价格这里只是预估显示，真正的金额由服务端按同一套价格规则算。
 */
export function ManualOrderForm({ batches, products, flavours }: {
  batches: Batch[]; products: Product[]; flavours: Flavour[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [needsForce, setNeedsForce] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [batchId, setBatchId] = useState(batches[0]?.id ?? "");
  const [slot, setSlot] = useState<string>(PICKUP_LATER);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [wechatId, setWechatId] = useState("");
  const [gift, setGift] = useState("");
  const [method, setMethod] = useState<(typeof METHODS)[number]["value"]>("cash");
  const [channel, setChannel] = useState<(typeof CHANNELS)[number]["value"]>("wechat");
  const [atPickup, setAtPickup] = useState(false);
  const [total, setTotal] = useState("");
  const [note, setNote] = useState("");
  const [receipt, setReceipt] = useState(true);

  const batch = batches.find((b) => b.id === batchId) ?? null;
  const offered = useMemo(() => (batch ? offeredFlavours(batch, flavours) : []), [batch, flavours]);

  // 每一行 = 规格 + 口味；这一期没设口味时只按规格卖
  const lines = useMemo(() => products.flatMap((p) => p.variants.flatMap((v) =>
    offered.length
      ? offered.map((f) => ({ key: lineKey(v.id, f.id), variant: v, flavour: f as Flavour | null }))
      : [{ key: lineKey(v.id), variant: v, flavour: null as Flavour | null }]
  )), [products, offered]);

  const chosen = lines.filter((l) => (qty[l.key] ?? 0) > 0);
  const boxes = chosen.reduce((n, l) => n + qty[l.key], 0);
  const subtotal = chosen.reduce(
    (sum, l) => sum + effectivePrice(batch, l.variant, l.flavour?.id ?? null) * qty[l.key], 0
  );
  const totalCents = toCents(total);
  const totalBad = total.trim() !== "" && totalCents === null;
  const canReceipt = !!email.trim() && !atPickup;

  function reset() {
    setQty({}); setName(""); setPhone(""); setEmail(""); setWechatId(""); setGift("");
    setAtPickup(false); setTotal(""); setNote(""); setSlot(PICKUP_LATER); setReceipt(true);
    setNeedsForce(false);
  }

  async function submit(force: boolean) {
    setBusy(true); setErr(null); setMsg(null);
    try {
      const res = await fetch("/api/admin/orders", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          batchId,
          slotId: slot === PICKUP_LATER ? null : slot,
          items: chosen.map((l) => ({ variantId: l.variant.id, flavourId: l.flavour?.id ?? null, quantity: qty[l.key] })),
          contact: { name, phone, email, wechatId, giftMessage: gift },
          channel, paymentMethod: method, collectAtPickup: atPickup,
          totalCents, adminNote: note, sendReceipt: canReceipt && receipt, force,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNeedsForce(!!d.needsForce);
        throw new Error(d.error ?? "添加失败");
      }
      const tail = d.receipt === "sent" ? "，收据已发到顾客邮箱"
        : d.receipt === "failed" ? "，但收据邮件没发出去" : "";
      setMsg(`已添加订单 ${d.orderNo}（${formatCents(d.total)}）${tail}`);
      reset();
      setOpen(false);
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "添加失败");
    } finally { setBusy(false); }
  }

  if (batches.length === 0) {
    return <p className="admin-sub" style={{ marginTop: 18 }}>没有开放中或已截单的批次，先去「批次」里建一批才能添加订单。</p>;
  }

  return (
    <div className="manual-order">
      <div className="coupon-toolbar">
        <button type="button" className="admin-btn" onClick={() => { setOpen((v) => !v); setErr(null); }}>
          {open ? "收起" : "+ 手动添加订单"}
        </button>
        {msg && <span className="coupon-ok">{msg}</span>}
      </div>

      {open && (
        <form className="manual-order-form" onSubmit={(e) => { e.preventDefault(); void submit(false); }}>
          <div className="coupon-form">
            <label>
              <span>批次</span>
              <select className="field" value={batchId}
                onChange={(e) => { setBatchId(e.target.value); setQty({}); setSlot(PICKUP_LATER); setNeedsForce(false); }}>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name_zh}（{BATCH_STATUS[b.status] ?? b.status} · 已成交 {b.boxes_taken}/{b.capacity_boxes} 盒）
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>取货时间</span>
              <select className="field" value={slot} onChange={(e) => { setSlot(e.target.value); setNeedsForce(false); }}>
                <option value={PICKUP_LATER}>{PICKUP_LATER_LABEL.zh}</option>
                {batch?.slots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {fmtPickup(s, "zh")}（{s.orders_taken}/{s.max_orders} 单）
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="manual-order-lines">
            <span className="manual-order-label">数量</span>
            {lines.map((l) => {
              const n = qty[l.key] ?? 0;
              const price = effectivePrice(batch, l.variant, l.flavour?.id ?? null);
              return (
                <div key={l.key} className="manual-order-line">
                  <span>{l.variant.name_zh}{l.flavour ? ` · ${l.flavour.name_zh}` : ""}</span>
                  <span className="admin-sub">{formatCents(price)}</span>
                  <input className="field" type="number" min={0} max={200} inputMode="numeric"
                    value={n || ""} placeholder="0" aria-label={`${l.variant.name_zh} ${l.flavour?.name_zh ?? ""} 数量`}
                    onChange={(e) => {
                      const v = Math.max(0, Math.min(200, parseInt(e.target.value || "0", 10) || 0));
                      setQty((q) => ({ ...q, [l.key]: v })); setNeedsForce(false);
                    }} />
                </div>
              );
            })}
          </div>

          <div className="coupon-form">
            <label><span>顾客姓名 *</span>
              <input className="field" value={name} onChange={(e) => setName(e.target.value)} required /></label>
            <label><span>电话</span>
              <input className="field" value={phone} inputMode="tel" onChange={(e) => setPhone(e.target.value)} /></label>
            <label><span>微信号</span>
              <input className="field" value={wechatId} onChange={(e) => setWechatId(e.target.value)} /></label>
            <label><span>邮箱（选填，填了会收到取货提醒）</span>
              <input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <label><span>礼品留言</span>
              <input className="field" value={gift} onChange={(e) => setGift(e.target.value)} /></label>
            <label><span>渠道</span>
              <select className="field" value={channel}
                onChange={(e) => setChannel(e.target.value as typeof channel)}>
                {CHANNELS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select></label>
            <label><span>付款方式</span>
              <select className="field" value={method}
                onChange={(e) => setMethod(e.target.value as typeof method)}>
                {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select></label>
            <label><span>实收金额（加元，留空 = 按价格 {formatCents(subtotal)}）</span>
              <input className="field" inputMode="decimal" value={total} placeholder={(subtotal / 100).toFixed(2)}
                aria-invalid={totalBad} onChange={(e) => setTotal(e.target.value)} /></label>
            <label><span>备注（只有后台看得到）</span>
              <input className="field" value={note} onChange={(e) => setNote(e.target.value)} /></label>
          </div>

          <div className="manual-order-checks">
            <label>
              <input type="checkbox" checked={atPickup} onChange={(e) => setAtPickup(e.target.checked)} />
              还没收钱，取货时再收（订单备注会标上【取货时收款】）
            </label>
            <label style={{ opacity: canReceipt ? 1 : .5 }}>
              <input type="checkbox" checked={canReceipt && receipt} disabled={!canReceipt}
                onChange={(e) => setReceipt(e.target.checked)} />
              给顾客发收据邮件{!email.trim() ? "（需要填邮箱）" : atPickup ? "（还没收钱时不发：收据上写的是已付款）" : ""}
            </label>
          </div>

          <div className="coupon-toolbar">
            <button type="submit" className="admin-btn"
              disabled={busy || boxes === 0 || !name.trim() || totalBad}>
              {busy ? "添加中…" : `添加订单 · ${boxes} 盒 · ${formatCents(totalCents ?? subtotal)}`}
            </button>
            {needsForce && (
              <button type="button" className="admin-btn admin-btn-danger" disabled={busy}
                onClick={() => void submit(true)}>
                仍然添加
              </button>
            )}
            {err && <span className="coupon-bad">{err}</span>}
          </div>
        </form>
      )}
    </div>
  );
}
