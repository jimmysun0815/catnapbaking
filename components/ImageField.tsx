"use client";

import { useRef, useState } from "react";

/**
 * 后台的图片栏：预览 + 上传 + 移除。
 * 上传成功后只把地址交给父表单，真正写进商品/口味要等父表单点保存。
 */
export function ImageField({
  value, onChange, folder, label = "图片",
}: {
  value: string | null;
  onChange: (url: string | null) => void;
  folder: "products" | "flavours" | "settings";
  label?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true); setMsg(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("folder", folder);
      const res = await fetch("/api/admin/upload", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "上传失败");
      onChange(data.url);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "上传失败");
    } finally {
      setBusy(false);
      // 清空选择，同一张图改完再传一次也能触发 change
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="image-field">
      <span className="image-field-label">{label}</span>
      <div className="image-field-row">
        {value
          // 后台预览，图片可能来自存储桶也可能是代码里的旧路径，不走 next/image 的域名白名单。
          // 站点设置里的图（微信二维码）完整显示原比例；商品和口味图按方形裁切预览
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={value} alt="" className={`image-thumb ${folder === "settings" ? "image-thumb-contain" : ""}`} />
          : <div className="image-thumb image-thumb-empty">无图</div>}
        <div className="image-field-actions">
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
          <button type="button" className="link-btn" disabled={busy}
            onClick={() => input.current?.click()}>
            {busy ? "上传中…" : value ? "换一张" : "上传图片"}
          </button>
          {value && (
            <button type="button" className="link-btn" disabled={busy} onClick={() => onChange(null)}>
              移除
            </button>
          )}
          <span className="variant-hint">JPG / PNG / WebP，不超过 5MB</span>
        </div>
      </div>
      {msg && <p className="variant-msg">{msg}</p>}
    </div>
  );
}
