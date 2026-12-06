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
export function EtransferWatch() {
  const router = useRouter();
  useEffect(() => {
    let n = 0;
    const id = setInterval(() => {
      n += 1;
      if (document.visibilityState === "visible") router.refresh();
      if (n >= 480) clearInterval(id);
    }, 15_000);
    return () => clearInterval(id);
  }, [router]);
  return null;
}
