"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { formatCents } from "@/lib/money";
import type { PriceInfo } from "@/lib/pricing";
import type { Flavour, Locale } from "@/lib/types";

export type FlavourDetail = {
  flavour: Flavour;
  /** 混装时一盒里各口味的块数说明，其他口味为空 */
  mixText?: string | null;
  /** 混装由哪些口味组成：混装自己没配图时，用它们的图拼一张 */
  parts?: Flavour[];
  price: PriceInfo;
  /** 规格名，比如「12 块礼盒」，只在有多个规格时有用 */
  variantName: string;
  inCart: number;
  canAdd: boolean;
};

/**
 * 下单页点口味名字弹出的介绍框：大图、名字、描述，底部可以直接加一盒。
 * 用原生 <dialog>：Esc 关闭、焦点锁在框里、背后不能点，都是浏览器自带的。
 */
export function FlavourDialog({
  locale, detail, onClose, onAdd,
}: {
  locale: Locale;
  detail: FlavourDetail | null;
  onClose: () => void;
  onAdd: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const zh = locale === "zh";

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (detail && !d.open) d.showModal();
    if (!detail && d.open) d.close();
  }, [detail]);

  const f = detail?.flavour;
  const name = f ? (zh ? f.name_zh : f.name_en) : "";
  const desc = f ? (zh ? f.desc_zh : f.desc_en) : null;
  // 混装没配图：用组成它的口味的图左右拼
  const partImages = f && !f.image_url
    ? (detail?.parts ?? []).map((p) => p.image_url).filter((u): u is string => !!u)
    : [];

  return (
    <dialog
      ref={ref}
      className="flavour-dialog"
      aria-labelledby="flavour-dialog-title"
      onClose={onClose}
      // 点遮罩（dialog 本身，不是里面的内容）关闭
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      {detail && f && (
        <div className="flavour-dialog-body">
          <button type="button" className="flavour-dialog-close" onClick={onClose}
            aria-label={zh ? "关闭" : "Close"}>
            <X size={18} />
          </button>

          {f.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={f.image_url} alt={name} className="flavour-dialog-img" />
          ) : partImages.length > 1 ? (
            <div className="flavour-dialog-img flavour-dialog-split">
              {partImages.map((u) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={u} src={u} alt="" />
              ))}
            </div>
          ) : null}

          <div className="flavour-dialog-text">
            <h3 id="flavour-dialog-title">{name}</h3>
            {detail.mixText && <p className="flavour-dialog-mix">{detail.mixText}</p>}
            {desc
              ? <p className="flavour-dialog-desc">{desc}</p>
              : !detail.mixText && (
                <p className="flavour-dialog-desc is-empty">
                  {zh ? "这个口味还没有写介绍。" : "No description yet."}
                </p>
              )}
          </div>

          <div className="flavour-dialog-foot">
            <div className="flavour-dialog-price">
              {detail.price.original != null && <s>{formatCents(detail.price.original, locale)}</s>}
              <b className={detail.price.original != null ? "is-sale" : ""}>
                {formatCents(detail.price.price, locale)}
              </b>
              <small>{detail.variantName}</small>
            </div>
            <button type="button" className="flavour-dialog-add" disabled={!detail.canAdd}
              onClick={onAdd}>
              {detail.canAdd
                ? (zh ? "加一盒" : "Add a box")
                : (zh ? "已经没有余量了" : "None left")}
              {detail.inCart > 0 && (
                <span>{zh ? `已选 ${detail.inCart}` : `${detail.inCart} in cart`}</span>
              )}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
