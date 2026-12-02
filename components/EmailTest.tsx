"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Source = "settings" | "env" | "default";

const SOURCE_LABEL: Record<Source, string> = {
  settings: "后台设置",
  env: "环境变量 EMAIL_FROM",
  default: "默认值",
};

/**
 * 后台：改邮件发件人，并发一封测试邮件确认能发出去。
 * 订单确认、取货提醒、营销群发都用这个发件人。
 */
export function EmailTest({
  configured, senderName, senderAddress, source, defaultTo,
}: {
  configured: boolean;
  senderName: string;
  senderAddress: string;
  source: Source;
  defaultTo: string;
}) {
  const router = useRouter();
  const [name, setName] = useState(senderName);
  const [address, setAddress] = useState(senderAddress);
  const [to, setTo] = useState(defaultTo);
  const [busy, setBusy] = useState<null | "save" | "test">(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const dirty = name.trim() !== senderName || address.trim() !== senderAddress;

  async function save() {
    setBusy("save"); setMsg(null);
    try {
      const res = await fetch("/api/admin/email-settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim() || null, address: address.trim() || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "保存失败");
      setMsg({ ok: true, text: "发件人已保存，下一封邮件起生效。建议再发一封测试邮件确认。" });
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "保存失败" });
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    setBusy("test"); setMsg(null);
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
      setBusy(null);
    }
  }

  return (
    <div className="variant-form editor-panel" style={{ marginTop: 16 }}>
      <div style={{ gridColumn: "1 / -1", fontSize: 13, lineHeight: 1.9 }}>
        <div>
          Resend 密钥：
          {configured
            ? <span style={{ color: "#4a6b46" }}>已配置</span>
            : <span style={{ color: "#a8433a" }}>没有配置，邮件只会写进日志，不会发出（在 Vercel 里加 RESEND_API_KEY）</span>}
        </div>
        <div style={{ color: "#826b5a", fontSize: 12 }}>
          当前发件人来自：{SOURCE_LABEL[source]}
        </div>
      </div>

      <label>
        <span>发件人名称（顾客收件箱里显示的名字）</span>
        <input className="field" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        <span>发件邮箱（域名必须已在 Resend 验证）</span>
        <input className="field" type="email" value={address} maxLength={120}
          autoCapitalize="none" autoCorrect="off" spellCheck={false}
          placeholder="orders@catnapbaking.com" onChange={(e) => setAddress(e.target.value)} />
      </label>
      <div className="variant-actions">
        <button type="button" className="admin-btn" onClick={save} disabled={!!busy || !dirty}>
          {busy === "save" ? "保存中…" : "保存发件人"}
        </button>
      </div>

      <label style={{ marginTop: 8 }}>
        <span>测试邮件发到</span>
        <input className="field" type="email" value={to} onChange={(e) => setTo(e.target.value)}
          autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="you@example.com" />
      </label>
      <div className="variant-actions">
        <button type="button" className="admin-btn" onClick={test} disabled={!!busy || !to.includes("@") || dirty}>
          {busy === "test" ? "发送中…" : "发一封测试邮件"}
        </button>
        {dirty && <span className="variant-hint">先保存发件人，再测试</span>}
      </div>

      {msg && (
        <p className={msg.ok ? "variant-hint" : "variant-msg"} style={{ gridColumn: "1 / -1", margin: 0, wordBreak: "break-word" }}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
