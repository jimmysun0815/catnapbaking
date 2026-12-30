"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { MarketEvent } from "@/lib/market";

const dollars = (c: number | null | undefined) => (c == null ? "" : String(c / 100));

/** 新建活动 / 改活动设置。不传 event 就是新建 */
export function MarketEventForm({ event, flavours }: {
  event?: MarketEvent; flavours: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function send(method: "POST" | "PATCH", body: unknown) {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/admin/market/events", {
        method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) { setErr(data.error ?? "保存失败"); return; }
      if (method === "POST") router.push(`/admin/market/${data.id}`);
      else { setOpen(false); router.refresh(); }
    } catch {
      setErr("网络断了，请重试。");
    } finally {
      setBusy(false);
    }
  }

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    const cents = (k: string) => (text(k) ? Math.round(Number(text(k)) * 100) : null);
    const fields = {
      name: text("name"), event_date: text("event_date"), location: text("location"),
      unit_price_cents: cents("unit") ?? 0,
      bundle_qty: text("bundle_qty") ? Number(text("bundle_qty")) : null,
      bundle_price_cents: cents("bundle_price"),
      donate_percent: Number(text("donate_percent") || 0), donate_to: text("donate_to"),
      stock: Object.fromEntries(flavours.filter((x) => text(`stock-${x.id}`)).map((x) => [x.id, Number(text(`stock-${x.id}`))])),
    };
    if (event) send("PATCH", { id: event.id, fields });
    else send("POST", fields);
  }

  return (
    <div style={{ marginTop: 18 }}>
      <div className="variant-actions">
        <button type="button" className="admin-btn" onClick={() => setOpen((v) => !v)}>
          {open ? "收起" : event ? "改价格、带货数量" : "新建活动"}
        </button>
        {event && (
          <button type="button" className="link-btn" disabled={busy}
            onClick={() => send("PATCH", { id: event.id, closed: !event.closed })}>
            {event.closed ? "重新打开活动" : "结束活动"}
          </button>
        )}
        {err && <span className="variant-msg" role="alert">{err}</span>}
      </div>
      {open && (
        <form className="coupon-form" onSubmit={save}>
          <label><span>活动名</span><input className="field" name="name" required maxLength={80} defaultValue={event?.name} /></label>
          <label><span>日期</span><input className="field" name="event_date" type="date" required defaultValue={event?.event_date} /></label>
          <label><span>地点</span><input className="field" name="location" maxLength={120} defaultValue={event?.location} /></label>
          <label><span>单块价（$）</span><input className="field" name="unit" type="number" step="0.01" min="0" required defaultValue={event ? dollars(event.unit_price_cents) : "3.5"} /></label>
          <label><span>组合：任选几块</span><input className="field" name="bundle_qty" type="number" min="2" placeholder="不做组合就留空" defaultValue={event ? event.bundle_qty ?? "" : "3"} /></label>
          <label><span>组合价（$）</span><input className="field" name="bundle_price" type="number" step="0.01" min="0" defaultValue={event ? dollars(event.bundle_price_cents) : "10"} /></label>
          <label><span>捐出收入的（%）</span><input className="field" name="donate_percent" type="number" min="0" max="100" defaultValue={event?.donate_percent ?? 0} /></label>
          <label><span>捐给谁</span><input className="field" name="donate_to" maxLength={80} defaultValue={event?.donate_to} /></label>
          {flavours.map((x) => (
            <label key={x.id}><span>{x.name} · 带几块</span>
              <input className="field" name={`stock-${x.id}`} type="number" min="0" placeholder="不填就不算剩余" defaultValue={event?.stock[x.id] ?? ""} />
            </label>
          ))}
          <div className="variant-actions"><button className="admin-btn" disabled={busy}>{busy ? "保存中…" : "保存"}</button></div>
        </form>
      )}
    </div>
  );
}
