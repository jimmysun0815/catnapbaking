"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Flavour } from "@/lib/types";

/**
 * 已建批次的口味。点一下切换，改动后出现「保存」。
 * 建批次时选错了、或者周中想加一个口味，在这里改，不用重建批次。
 */
export function BatchFlavours({
  batchId, flavours, selected,
}: { batchId: string; flavours: Flavour[]; selected: string[] }) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>(selected);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const dirty = picked.length !== selected.length || picked.some((id) => !selected.includes(id));

  async function save() {
    if (picked.length === 0) { setMsg("至少选一个口味"); return; }
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/admin/batches", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: batchId, flavour_ids: picked }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "保存失败");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  if (flavours.length === 0) return <span style={{ color: "#826b5a", fontSize: 12 }}>口味库是空的</span>;

  return (
    <div>
      <div className="chip-row chip-row-tight">
        {flavours.map((fl) => {
          const on = picked.includes(fl.id);
          return (
            <button key={fl.id} type="button" disabled={busy}
              className={`pay-method chip-sm ${on ? "is-on" : ""}`} aria-pressed={on}
              onClick={() => { setMsg(null); setPicked((p) => on ? p.filter((x) => x !== fl.id) : [...p, fl.id]); }}>
              {fl.name_zh}{fl.is_mix ? "（混装，按其他勾选口味平分）" : ""}
            </button>
          );
        })}
        {dirty && (
          <button type="button" className="link-btn" onClick={save} disabled={busy}>
            {busy ? "保存中…" : "保存口味"}
          </button>
        )}
      </div>
      {selected.length === 0 && !dirty && (
        <div className="variant-hint" style={{ marginTop: 6 }}>还没选口味，前台暂时显示全部上架口味</div>
      )}
      {msg && <div className="variant-msg" style={{ marginTop: 6 }}>{msg}</div>}
    </div>
  );
}
