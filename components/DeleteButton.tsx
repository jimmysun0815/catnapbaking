"use client";

import { useState } from "react";

/**
 * 后台的删除按钮。点第一下变成「确认删除？」，再点才真的删，
 * 不用浏览器弹窗，也不会一下手滑删掉。
 */
export function DeleteButton({
  endpoint, id, onDone, label = "删除",
}: { endpoint: string; id: string; onDone: () => void; label?: string }) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function run() {
    if (!armed) { setArmed(true); setMsg(null); return; }
    setBusy(true);
    try {
      const res = await fetch(`${endpoint}?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "删除失败");
      onDone();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "删除失败");
      setArmed(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="link-btn link-danger" onClick={run} disabled={busy}
        onBlur={() => setArmed(false)}>
        {busy ? "删除中…" : armed ? "确认删除？再点一次" : label}
      </button>
      {msg && <span className="variant-msg" style={{ flexBasis: "100%" }}>{msg}</span>}
    </>
  );
}
