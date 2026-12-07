"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy } from "lucide-react";
import type { Locale } from "@/lib/types";

/** 一个要顾客照抄进网银的值：大字 + 复制按钮 */
export function CopyField({ label, value, copyValue, locale, hint }: {
  label: string; value: string; copyValue?: string; locale: Locale; hint?: string;
}) {
  const [done, setDone] = useState(false);
  const zh = locale === "zh";
  return (
    <div className="et-field">
      <div className="et-label">{label}</div>
      <div className="et-value-row">
        <span className="et-value">{value}</span>
        <button type="button" className="et-copy" onClick={async () => {
          try {
            await navigator.clipboard.writeText(copyValue ?? value);
            setDone(true);
            setTimeout(() => setDone(false), 1600);
          } catch { /* 剪贴板不可用时就让顾客手抄 */ }
        }}>
          {done ? <Check size={14} /> : <Copy size={14} />}
          {done ? (zh ? "已复制" : "Copied") : (zh ? "复制" : "Copy")}
        </button>
      </div>
      {hint && <div className="et-hint">{hint}</div>}
    </div>
  );
}

/** 等到账：每 15 秒刷新一次页面数据，最多 2 小时。到账后服务端会直接跳去成功页 */
export function EtransferWatch({ orderNo }: { orderNo: string }) {
  const router = useRouter();
  useEffect(() => {
    let n = 0;
    let stopped = false;
    // 每 10 秒问一次：服务器顺手读收款邮箱（全站限流），状态变了就刷新页面跳到成功页
    const tick = async () => {
      n += 1;
      if (n > 720) { clearInterval(id); return; }   // 最多 2 小时
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/etransfer/poll", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orderNo }),
        });
        const data = await res.json().catch(() => ({}));
        if (!stopped && data.status && data.status !== "pending") { stopped = true; router.refresh(); }
      } catch { /* 网络抖动，下次再问 */ }
    };
    const id = setInterval(tick, 10_000);
    return () => { stopped = true; clearInterval(id); };
  }, [router, orderNo]);
  return null;
}
