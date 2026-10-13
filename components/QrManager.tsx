"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export type QrRow = {
  id: string; code: string; label: string; target_path: string;
  active: boolean; scan_count: number; note: string | null; created_at: string;
};

export type QrStat = { qr_code_id: string; visits: number; orders: number; revenue: number };

/** 预览用的 SVG，由服务端预先生成，省得每行都去打一次接口 */
export type QrPreview = Record<string, string>;

export function QrManager({
  rows, stats, siteUrl, previews,
}: {
  rows: QrRow[]; stats: Record<string, QrStat>;
  siteUrl: string; previews: QrPreview;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [target, setTarget] = useState("/zh");
  const [note, setNote] = useState("");

  const urlOf = (c: string) => `${siteUrl}/q/${c}`;

  async function send(method: "POST" | "PATCH", body: Record<string, unknown>) {
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/admin/qr", {
        method, headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error ?? "操作失败");
      if (method === "POST") { setCode(""); setLabel(""); setNote(""); setOpen(false); }
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "操作失败");
    } finally { setBusy(false); }
  }

  async function copy(c: string) {
    try {
      await navigator.clipboard.writeText(urlOf(c));
      setCopied(c);
      setTimeout(() => setCopied(null), 1800);
    } catch { /* 剪贴板被拒绝时不打扰，链接本来就显示在页面上 */ }
  }

  return (
    <>
      <div className="coupon-toolbar">
        <button type="button" className="admin-btn" onClick={() => setOpen((v) => !v)}>
          {open ? "收起" : "+ 新建二维码"}
        </button>
        {err && <span className="coupon-bad">{err}</span>}
      </div>

      {open && (
        <div className="coupon-form">
          <label>
            <span>短码（会印在盒子上）</span>
            <input className="field" value={code} placeholder="如 b1"
              onChange={(e) => setCode(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} />
          </label>
          <label>
            <span>说明（只有后台看得到）</span>
            <input className="field" value={label} placeholder="如 6 个装盒底"
              onChange={(e) => setLabel(e.target.value)} />
          </label>
          <label>
            <span>扫码后去哪（站内路径）</span>
            <input className="field" value={target}
              onChange={(e) => setTarget(e.target.value)} />
          </label>
          <label style={{ gridColumn: "1 / -1" }}>
            <span>备注</span>
            <input className="field" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="variant-actions">
            <button type="button" className="admin-btn" disabled={busy || !code || !label}
              onClick={() => send("POST", { code, label, targetPath: target, note: note || null })}>
              {busy ? "创建中…" : "创建"}
            </button>
            <span className="variant-hint">
              短码印上盒子就改不了，但它指向哪个页面随时能改。建议按盒型分开建，
              以后才分得出哪种包装带来的顾客多。
            </span>
          </div>
        </div>
      )}

      {rows.length === 0 ? (
        <p className="admin-foot-note">还没有二维码。印盒子之前先在这里建好。</p>
      ) : (
        <div className="table-scroll" style={{ marginTop: 26 }}>
          <table className="admin-table">
            <thead>
              <tr>
                <th>二维码</th><th>短码 / 说明</th><th>链接</th><th>跳转到</th>
                <th className="num">扫描</th><th className="num">访问</th>
                <th className="num">订单</th><th className="num">营收</th>
                <th>状态</th><th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const s = stats[r.id];
                return (
                  <tr key={r.id}>
                    <td>
                      {previews[r.code] && (
                        <div className="qr-thumb"
                          dangerouslySetInnerHTML={{ __html: previews[r.code] }} />
                      )}
                      <div className="qr-dl">
                        <a href={`/api/admin/qr/image?code=${r.code}&format=svg`} download>SVG</a>
                        <a href={`/api/admin/qr/image?code=${r.code}&format=png&size=2048`} download>PNG</a>
                      </div>
                    </td>
                    <td>
                      <strong style={{ letterSpacing: ".06em" }}>{r.code}</strong>
                      <div style={{ color: "#826b5a", fontSize: 11 }}>{r.label}</div>
                    </td>
                    <td style={{ fontSize: 11 }}>
                      <code>{urlOf(r.code)}</code>
                      <button type="button" className="link-btn" style={{ marginLeft: 8 }}
                        onClick={() => copy(r.code)}>
                        {copied === r.code ? "已复制" : "复制"}
                      </button>
                    </td>
                    <td style={{ color: "#826b5a", fontSize: 12 }}>
                      <input className="field" style={{ fontSize: 12, padding: "6px 8px", minWidth: 120 }}
                        defaultValue={r.target_path}
                        onBlur={(e) => {
                          const v = e.target.value.trim();
                          if (v && v !== r.target_path) send("PATCH", { id: r.id, targetPath: v });
                        }} />
                    </td>
                    <td className="num">{r.scan_count}</td>
                    <td className="num">{s?.visits ?? 0}</td>
                    <td className="num">{s?.orders ?? 0}</td>
                    <td className="num">
                      {s?.revenue ? `CA$${(s.revenue / 100).toFixed(2)}` : "—"}
                    </td>
                    <td>
                      <span className={`pill ${r.active ? "pill-paid" : "pill-quiet"}`}>
                        {r.active ? "启用" : "停用"}
                      </span>
                    </td>
                    <td className="num">
                      <button type="button" className="link-btn" disabled={busy}
                        onClick={() => send("PATCH", { id: r.id, active: !r.active })}>
                        {r.active ? "停用" : "启用"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
