"use client";

import { useState } from "react";
import type { Flavour } from "@/lib/types";
import { WEEK_RULE, type WeekOption } from "@/lib/batch-weeks";

/** 新建批次。选好「哪一周」，开单、截单、取货日和名称都按每周固定节奏自动填（lib/batch-weeks.ts） */
export function BatchForm({ flavours, dbReady, weeks, takenFridays = [] }: {
  flavours: Flavour[]; dbReady: boolean;
  /** 接下来可以建的几周（服务端按店铺时间算好） */
  weeks: WeekOption[];
  /** 已经有批次的那几周（取货周五），在下拉里标出来 */
  takenFridays?: string[];
}) {
  const taken = new Set(takenFridays);
  // 默认选第一个还没建批次的周
  const first = weeks.find((w) => !taken.has(w.friday)) ?? weeks[0];

  const [week, setWeek] = useState(first?.friday ?? "");
  const [f, setF] = useState({
    name_zh: first?.nameZh ?? "",
    name_en: first?.nameEn ?? "",
    opens_at: first?.opensAt ?? "", closes_at: first?.closesAt ?? "",
    capacity_boxes: 80,
    pickup_address: "Richmond, BC（下单后邮件告知具体地址）",
    pickup_note_zh: "取货时请报订单号。请在五天之内享用。",
    pickup_note_en: "Give your order number at pickup. Best enjoyed within 5 days.",
    pickup_date: first?.friday ?? "",
    slot_start_hour: WEEK_RULE.slotStartHour as number,
    slot_count: WEEK_RULE.slotCount as number,
    slot_minutes: WEEK_RULE.slotMinutes as number,
    slot_max_orders: WEEK_RULE.slotMaxOrders as number,
    include_weekend: true, weekend_max_orders: 40,
    open_now: true,
  });

  /** 换一周：开单、截单、取货日、名称一起换 */
  function pickWeek(friday: string) {
    const w = weeks.find((x) => x.friday === friday);
    setWeek(friday);
    if (!w) return;
    setF((prev) => ({
      ...prev, name_zh: w.nameZh, name_en: w.nameEn,
      opens_at: w.opensAt, closes_at: w.closesAt, pickup_date: w.friday,
    }));
  }
  const fmtWall = (wall: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(wall);
    if (!m) return wall;
    const wd = "日一二三四五六"[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()];
    return `${+m[2]}月${+m[3]}日 周${wd} ${m[4]}:${m[5]}`;
  };
  const slotEnd = (() => {
    const total = f.slot_start_hour * 60 + f.slot_count * f.slot_minutes;
    return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  })();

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

      <div className="week-pick">
        <label className="auth-field-label" htmlFor="wk">哪一周</label>
        <select id="wk" className="field" value={week} onChange={(e) => pickWeek(e.target.value)}>
          {weeks.map((w) => (
            <option key={w.friday} value={w.friday}>
              {w.label}{taken.has(w.friday) ? "（已有批次）" : ""}
            </option>
          ))}
        </select>
        <p className="admin-sub week-pick-sum">
          开单 <b>{fmtWall(f.opens_at)}</b> · 截单 <b>{fmtWall(f.closes_at)}</b> ·
          自取 <b>{fmtWall(`${f.pickup_date}T${String(f.slot_start_hour).padStart(2, "0")}:00`)}</b>
          {" "}起，每 {f.slot_minutes} 分钟一个时段，到 {slotEnd}
        </p>
        {taken.has(week) && <p className="alert" style={{ margin: "6px 0 0" }}>这一周已经有批次了，确定要再建一个吗？</p>}
      </div>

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
          <label className="auth-field-label" htmlFor="cap">总产能（盒）</label>
          <input id="cap" className="field" type="number" min={1} required value={f.capacity_boxes}
            onChange={(e) => set("capacity_boxes", Number(e.target.value))} />
        </div>

        <div className="form-wide">
          <label className="auth-field-label" htmlFor="pa">自取地点</label>
          <input id="pa" className="field" required value={f.pickup_address}
            onChange={(e) => set("pickup_address", e.target.value)} />
        </div>
      </div>

      {/* 一般不用动：按上面选的那一周自动填好了 */}
      <details className="form-block week-override">
        <summary className="auth-field-label">改时间（一般不用动）</summary>
        <div className="form-grid" style={{ marginTop: 12 }}>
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
            <label className="auth-field-label" htmlFor="pd">自取日期（周五）</label>
            <input id="pd" className="field" type="date" required value={f.pickup_date}
              onChange={(e) => set("pickup_date", e.target.value)} />
          </div>
        </div>
      </details>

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
          默认：17 点起、每段 30 分钟、6 段 → 17:00–17:30、17:30–18:00 … 19:30–20:00。想延长到更晚就把段数调大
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
