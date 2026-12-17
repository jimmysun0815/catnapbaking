import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight } from "lucide-react";
import { fmtDateTime, shopDateKey, shopParts } from "@/lib/time";
import type { Batch, Locale } from "@/lib/types";

/**
 * 圣诞期间替换首页最上面的头图区（见 lib/christmas.ts）。
 *
 * 截单、最早取货、哪几天能取都从批次数据读，后台改了时间这里跟着变，
 * 不会出现首页写一个时间、下单页又是另一个时间。
 */
const COPY = {
  zh: {
    kicker: "Christmas · 圣诞限定批次",
    title: "圣诞快乐",
    accent: "圣诞批次，现在可以预订了",
    lede: "把一盒不太甜的曲奇，带去今年的圣诞餐桌。送人、聚会、留给自己，都刚刚好。",
    cta: "预订圣诞批次",
    closes: "截单",
    earliest: "最早取货",
    days: "这几天都可以取",
    full: "圣诞批次已订满",
    fullCta: "看看还能订哪一批",
    note: "数量有限，订满即止",
    alt: "圣诞树下的不太甜研究所曲奇礼盒",
    sticker: <><span>圣诞</span><strong>限定</strong></>,
    caption: "Merry Christmas",
    weekday: (w: number) => `周${"日一二三四五六"[w]}`,
    day: (m: number, d: number) => `${m}月${d}日`,
  },
  en: {
    kicker: "Christmas · Holiday bake",
    title: "Merry Christmas",
    accent: "Our Christmas bake is open for orders",
    lede: "Bring a box of not-too-sweet cookies to this year's Christmas table. For gifting, for the party, or just for you.",
    cta: "Order the Christmas bake",
    closes: "Orders close",
    earliest: "Earliest pickup",
    days: "Pick up on any of these days",
    full: "The Christmas bake is sold out",
    fullCta: "See other bakes",
    note: "Small batch, until sold out",
    alt: "A Cat Nap Baking cookie box under the Christmas tree",
    sticker: <><span>Holiday</span><strong>bake</strong></>,
    caption: "圣诞快乐",
    weekday: (w: number) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][w],
    day: (m: number, d: number) => `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${d}`,
  },
} as const;

export function ChristmasHero({ locale, batch, href }: { locale: Locale; batch: Batch; href: string }) {
  const c = COPY[locale];
  const slots = [...batch.slots].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const first = slots[0];
  // 每个取货日只出现一次
  const days = [...new Map(slots.map((s) => [shopDateKey(s.starts_at), s.starts_at])).values()];
  const soldOut = batch.capacity_boxes - batch.boxes_taken <= 0;

  return (
    <section className="zh-hero hero-shell xmas-hero">
      <div className="hero-copy">
        <div className="kicker"><span className="kicker-dot xmas-dot" /> {c.kicker}</div>
        <h1>{c.title}<br /><em>{c.accent}</em></h1>
        <p className="hero-lede">{c.lede}</p>

        <dl className="xmas-facts">
          <div>
            <dt>{c.closes}</dt>
            <dd>{fmtDateTime(batch.closes_at, locale)}</dd>
          </div>
          {first && (
            <div>
              <dt>{c.earliest}</dt>
              <dd>{fmtDateTime(first.starts_at, locale)}</dd>
            </div>
          )}
        </dl>

        {days.length > 0 && (
          <div className="xmas-days">
            <p>{c.days}</p>
            <ul>
              {days.map((iso) => {
                const p = shopParts(iso);
                return (
                  <li key={iso}>
                    <strong>{c.day(p.month, p.day)}</strong>
                    <span>{c.weekday(p.weekday)}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="hero-cta-row">
          {soldOut ? (
            <>
              <span className="xmas-soldout">{c.full}</span>
              <Link href={`/${locale}/order`} className="text-link">{c.fullCta}</Link>
            </>
          ) : (
            <Link href={href} className="order-button xmas-button">
              {c.cta}
              <ArrowUpRight size={16} strokeWidth={1.8} />
            </Link>
          )}
        </div>
        {!soldOut && <p className="xmas-note">{c.note}</p>}
      </div>

      <div className="hero-image-frame xmas-frame">
        <Image
          src="/brand/xmas-box.jpg"
          alt={c.alt}
          fill
          loading="eager"
          fetchPriority="high"
          sizes="(max-width: 680px) 100vw, (max-width: 1100px) 50vw, 610px"
          style={{ objectFit: "cover", objectPosition: "center 40%" }}
        />
        <div className="image-sticker xmas-sticker">{c.sticker}</div>
        <div className="hero-caption">
          <span>12 / 25</span>
          <span>{c.caption}</span>
        </div>
      </div>
    </section>
  );
}
