"use client";

import { useState } from "react";
import type { Flavour } from "@/lib/types";

/** yyyy-mm-dd 和 datetime-local 输入框要的格式 */
function iso(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function isoLocal(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${iso(d)}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function BatchForm({ flavours, dbReady }: { flavours: Flavour[]; dbReady: boolean }) {
  // 默认一个批次就是一周：周日 0 点开单，周五中午 12 点截单，同一个周五取货。
  // 取「下一个周日」做起点（今天就是周日则从今天起），每一项都可以在表单里改
  const now = new Date();
  const sun = new Date(now); sun.setDate(now.getDate() + ((7 - now.getDay()) % 7));
  const opens = new Date(sun); opens.setHours(0, 0, 0, 0);
  const fri = new Date(sun); fri.setDate(sun.getDate() + 5);
  const closes = new Date(fri); closes.setHours(12, 0, 0, 0);
  const md = (d: Date) => `${d.getMonth() + 1}月${d.getDate()}日`;
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const [f, setF] = useState({
    name_zh: `${md(sun)}–${md(fri)} 当周`,
    name_en: `Week of ${MON[sun.getMonth()]} ${sun.getDate()}`,
    opens_at: isoLocal(opens), closes_at: isoLocal(closes),
    capacity_boxes: 80,
    pickup_address: "Richmond, BC（下单后邮件告知具体地址）",
    pickup_note_zh: "取货时请报订单号。请在五天之内享用。",
    pickup_note_en: "Give your order number at pickup. Best enjoyed within 5 days.",
    pickup_date: iso(fri),
    slot_start_hour: 18, slot_count: 3, slot_minutes: 60, slot_max_orders: 12,
    include_weekend: true, weekend_max_orders: 40,
    open_now: true,
  });
  // 这一周卖哪几个口味。口味先在上面的口味库里建好，这里勾选
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  function set<K extends keyof typeof f>(k: K, v: (typeof f)[K]) {
    setF((prev) => ({ ...prev, [k]: v }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (flavours.length > 0 && picked.length === 0) {
      setErr("请至少选一个这周要卖的口味。"); setMsg(null);
      return;
    }
    setBusy(true); setErr(null); setMsg(null);
    try {
      const res = await fetch("/api/admin/batches", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...f, flavour_ids: picked }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "创建失败");
      setMsg(`批次已创建，生成了 ${data.slots} 个自取时段。`);
      setTimeout(() => window.location.reload(), 900);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="batch-form">
      {!dbReady && (
        <p className="notice-box">
          数据库还没连上。填好 <code>.env.local</code> 里的 Supabase 变量、执行
          <code> supabase db push</code> 之后，这个表单才能真正写入。
        </p>
      )}

      <div className="form-grid">
        <div>
          <label className="auth-field-label" htmlFor="nz">中文名称</label>
          <input id="nz" className="field" required value={f.name_zh}
            placeholder="12月6日–12月11日 当周"
            onChange={(e) => set("name_zh", e.target.value)} />
        </div>
        <div>
          <label className="auth-field-label" htmlFor="ne">英文名称</label>
          <input id="ne" className="field" required value={f.name_en}
            placeholder="Week of Dec 6"
            onChange={(e) => set("name_en", e.target.value)} />
        </div>

        <div>
          <label className="auth-field-label" htmlFor="oa">开单时间</label>
          <input id="oa" className="field" type="datetime-local" required value={f.opens_at}
            onChange={(e) => set("opens_at", e.target.value)} />
        </div>
        <div>
          <label className="auth-field-label" htmlFor="ca">截单时间</label>
          <input id="ca" className="field" type="datetime-local" required value={f.closes_at}
            onChange={(e) => set("closes_at", e.target.value)} />
        </div>

        <div>
          <label className="auth-field-label" htmlFor="cap">总产能（盒）</label>
          <input id="cap" className="field" type="number" min={1} required value={f.capacity_boxes}
            onChange={(e) => set("capacity_boxes", Number(e.target.value))} />
        </div>
        <div>
          <label className="auth-field-label" htmlFor="pd">自取日期（周五）</label>
          <input id="pd" className="field" type="date" required value={f.pickup_date}
            onChange={(e) => set("pickup_date", e.target.value)} />
        </div>

        <div className="form-wide">
          <label className="auth-field-label" htmlFor="pa">自取地点</label>
          <input id="pa" className="field" required value={f.pickup_address}
            onChange={(e) => set("pickup_address", e.target.value)} />
        </div>
      </div>

      <fieldset className="form-block">
        <legend className="auth-field-label">周五自取时段（按下面的参数自动生成）</legend>
        <div className="form-grid form-grid-4">
          <div>
            <label className="auth-field-label" htmlFor="sh">起始整点</label>
            <input id="sh" className="field" type="number" min={0} max={23} value={f.slot_start_hour}
              onChange={(e) => set("slot_start_hour", Number(e.target.value))} />
          </div>
          <div>
            <label className="auth-field-label" htmlFor="sc">段数</label>
            <input id="sc" className="field" type="number" min={1} max={12} value={f.slot_count}
              onChange={(e) => set("slot_count", Number(e.target.value))} />
          </div>
          <div>
            <label className="auth-field-label" htmlFor="sm">每段分钟</label>
            <input id="sm" className="field" type="number" min={15} max={240} step={15} value={f.slot_minutes}
              onChange={(e) => set("slot_minutes", Number(e.target.value))} />
          </div>
          <div>
            <label className="auth-field-label" htmlFor="smo">每段上限（单）</label>
            <input id="smo" className="field" type="number" min={1} value={f.slot_max_orders}
              onChange={(e) => set("slot_max_orders", Number(e.target.value))} />
          </div>
        </div>
        <p className="admin-sub" style={{ marginTop: 10 }}>
          例：起始 18、3 段、每段 60 分钟 → 18:00–19:00、19:00–20:00、20:00–21:00
        </p>
        <label className="check-row" style={{ marginTop: 14 }}>
          <input type="checkbox" checked={f.include_weekend}
            onChange={(e) => set("include_weekend", e.target.checked)} />
          <span>加上之后的周六、周日（每天一个选项，顾客看到「具体时间微信联系」）</span>
        </label>
        {f.include_weekend && (
          <div style={{ maxWidth: 220, marginTop: 8 }}>
            <label className="auth-field-label" htmlFor="wmo">周六 / 周日每天上限（单）</label>
            <input id="wmo" className="field" type="number" min={1} value={f.weekend_max_orders}
              onChange={(e) => set("weekend_max_orders", Number(e.target.value))} />
          </div>
        )}
        <p className="admin-sub" style={{ marginTop: 10 }}>
          下单页永远另有一个「之后联系约自取时间」的选项，不占任何时段名额。
        </p>
      </fieldset>

      <fieldset className="form-block">
        <legend className="auth-field-label">这一周卖的口味（顾客下单时在这几个里选）</legend>
        {flavours.length === 0 ? (
          <p className="admin-sub" style={{ marginTop: 8 }}>
            口味库还是空的。先在上面的「口味库」里新增口味，再回来建批次。
          </p>
        ) : (
          <div className="chip-row">
            {flavours.map((fl) => {
              const on = picked.includes(fl.id);
              return (
                <button key={fl.id} type="button" aria-pressed={on}
                  className={`pay-method ${on ? "is-on" : ""}`}
                  onClick={() => setPicked((p) => on ? p.filter((x) => x !== fl.id) : [...p, fl.id])}>
                  {fl.name_zh}{fl.is_mix ? "（混装，按其他勾选口味平分）" : ""}
                </button>
              );
            })}
          </div>
        )}
      </fieldset>

      <label className="check-row">
        <input type="checkbox" checked={f.open_now}
          onChange={(e) => set("open_now", e.target.checked)} />
        <span>创建后立即开放下单（不勾则存为草稿）</span>
      </label>

      <button type="submit" className="summary-cta" disabled={busy} style={{ maxWidth: 260 }}>
        {busy ? "创建中…" : "创建批次"}
      </button>

      {msg && <p className="notice-box" style={{ marginTop: 16 }}>{msg}</p>}
      {err && <p className="alert">{err}</p>}
    </form>
  );
}
