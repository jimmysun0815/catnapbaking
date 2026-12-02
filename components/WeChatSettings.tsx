"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ImageField } from "./ImageField";

/** 后台：店里的微信号和二维码。付款成功页会用它引导顾客加微信 */
export function WeChatSettings({ wechatId, wechatQrUrl }: { wechatId: string | null; wechatQrUrl: string | null }) {
  const router = useRouter();
  const [id, setId] = useState(wechatId ?? "");
  const [qr, setQr] = useState<string | null>(wechatQrUrl);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/admin/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wechat_id: id.trim() || null, wechat_qr_url: qr }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "保存失败");
      setMsg({ ok: true, text: "已保存。顾客付款成功后就能看到。" });
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "保存失败" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="variant-form editor-panel" style={{ marginTop: 16 }}>
      <label>
        <span>微信号</span>
        <input className="field" value={id} maxLength={60} placeholder="顾客复制后在微信里搜索添加"
          autoCapitalize="none" autoCorrect="off" spellCheck={false}
          onChange={(e) => setId(e.target.value)} />
      </label>
      <div style={{ gridColumn: "1 / -1" }}>
        <ImageField value={qr} onChange={setQr} folder="settings" label="微信二维码（在微信里「我 → 名片 → 二维码」截图）" />
      </div>
      <div className="variant-actions">
        <button type="button" className="admin-btn" onClick={save} disabled={busy}>
          {busy ? "保存中…" : "保存"}
        </button>
        <span className="variant-hint">两项都留空时，付款成功页不显示加微信这一块。</span>
      </div>
      {msg && <p className={msg.ok ? "variant-hint" : "variant-msg"} style={{ gridColumn: "1 / -1", margin: 0 }}>{msg.text}</p>}
    </div>
  );
}
