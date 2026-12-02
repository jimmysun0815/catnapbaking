"use client";

import { useState } from "react";

/** 后台：看当前发信配置，发一封测试邮件确认能发出去 */
export function EmailTest({
  configured, from, defaultTo,
}: { configured: boolean; from: string; defaultTo: string }) {
  const [to, setTo] = useState(defaultTo);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function run() {
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/admin/test-email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ to: to.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "发送失败");
      setMsg({ ok: true, text: `已发出，去 ${to.trim()} 收件箱看一下（没看到的话看看垃圾邮件）。` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "发送失败" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="variant-form editor-panel" style={{ marginTop: 16 }}>
      <div style={{ gridColumn: "1 / -1", fontSize: 13, lineHeight: 1.9 }}>
        <div>发件人：<b>{from}</b></div>
        <div>
          Resend 密钥：
          {configured
            ? <span style={{ color: "#4a6b46" }}>已配置</span>
            : <span style={{ color: "#a8433a" }}>没有配置，邮件只会写进日志，不会发出</span>}
        </div>
      </div>
      <label>
        <span>测试邮件发到</span>
        <input className="field" type="email" value={to} onChange={(e) => setTo(e.target.value)}
          autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="you@example.com" />
      </label>
      <div className="variant-actions">
        <button type="button" className="admin-btn" onClick={run} disabled={busy || !to.includes("@")}>
          {busy ? "发送中…" : "发一封测试邮件"}
        </button>
      </div>
      {msg && (
        <p className={msg.ok ? "variant-hint" : "variant-msg"} style={{ gridColumn: "1 / -1", margin: 0, wordBreak: "break-word" }}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
