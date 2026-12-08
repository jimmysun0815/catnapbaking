"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Locale } from "@/lib/types";

export type OtherBatchCard = {
  id: string; href: string; name: string; isMain: boolean;
  pickup: string; closes: string; flavours: string; full: boolean;
};

/**
 * 下单页的「预订其他批次」小按钮。默认收起；点开列出其他开放中的批次，点哪批就去哪批的下单页。
 * 从首页「后面几期也可以提前预订」点过来（地址带 #more-batches）时自动展开。
 */
export function OtherBatches({ locale, batches }: { locale: Locale; batches: OtherBatchCard[] }) {
  const zh = locale === "zh";
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (window.location.hash !== "#more-batches") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 地址里的 hash 只能在浏览器里读
    setOpen(true);
    document.getElementById("more-batches")?.scrollIntoView({ block: "start" });
  }, []);

  if (batches.length === 0) return null;

  return (
    <div className="other-batches" id="more-batches">
      <button type="button" className={`other-batches-toggle ${open ? "is-open" : ""}`}
        aria-expanded={open} onClick={() => setOpen(!open)}>
        {zh ? "预订其他批次" : "Order for another week"}
        <span aria-hidden>{open ? "▴" : "▾"}</span>
      </button>

      {open && (
        <ul className="other-batches-list">
          {batches.map((b) => (
            <li key={b.id}>
              <Link href={b.href} className={`other-batch ${b.full ? "is-full" : ""}`}>
                <div className="other-batch-top">
                  <b>{b.pickup}</b>
                  {b.isMain && <span className="other-batch-tag">{zh ? "本周" : "This week"}</span>}
                  {b.full && <span className="other-batch-tag is-full">{zh ? "已订满" : "Full"}</span>}
                </div>
                <div className="other-batch-name">{b.name}</div>
                <div className="other-batch-meta">
                  {b.flavours && <span>{b.flavours}</span>}
                  <span>{zh ? `${b.closes} 截单` : `Orders close ${b.closes}`}</span>
                </div>
                <span className="other-batch-go">{zh ? "去预订 →" : "Order →"}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
