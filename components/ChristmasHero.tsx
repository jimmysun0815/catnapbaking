import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight } from "lucide-react";
import type { Batch, Locale } from "@/lib/types";

/**
 * 圣诞期间替换首页最上面的头图区（何时出现见 lib/christmas.ts）。
 *
 * 整块铺圣诞礼盒图：右边是清晰原图，往左融进同一张图的模糊版，文字白字压在上面。
 * 原图是竖的（1200×1600），直接横着拉满会糊，所以这样拼。
 *
 * 截单和取货时间是按站主定的安排写死的（2026 圣诞：22 日 15:00 截单，
 * 22 日 18:00 起可取，23–25 日全天可取）。后台批次的时段要和这里一致。
 */
const COPY = {
  zh: {
    kicker: "Merry Christmas · 圣诞限定批次",
    title: "圣诞快乐",
    accent: <>需要圣诞伴手礼？<br />现在就可以预订了！</>,
    lede: "把一盒不太甜的曲奇，带去今年的圣诞餐桌。送人、聚会、留给自己，都刚刚好。",
    facts: [
      { k: "截单", v: "12月22日 周二 15:00" },
      { k: "最早取货", v: "12月22日 周二 18:00" },
    ],
    daysLabel: "这几天都可以取",
    days: [
      { d: "12月22日", w: "周二 18:00 起" },
      { d: "12月23日", w: "周三" },
      { d: "12月24日", w: "周四" },
      { d: "12月25日", w: "周五" },
    ],
    cta: "预订圣诞批次",
    full: "圣诞批次已订满",
    fullCta: "看看还能订哪一批",
    note: "数量有限，订满即止",
    alt: "圣诞树下的不太甜研究所曲奇礼盒",
  },
  en: {
    kicker: "Merry Christmas · Holiday bake",
    title: "Merry Christmas",
    accent: <>Need a Christmas gift?<br />Order now!</>,
    lede: "Bring a box of not-too-sweet cookies to this year's Christmas table. For gifting, for the party, or just for you.",
    facts: [
      { k: "Orders close", v: "Tue, Dec 22 · 3:00 PM" },
      { k: "Earliest pickup", v: "Tue, Dec 22 · 6:00 PM" },
    ],
    daysLabel: "Pick up on any of these days",
    days: [
      { d: "Dec 22", w: "Tue, from 6 PM" },
      { d: "Dec 23", w: "Wed" },
      { d: "Dec 24", w: "Thu" },
      { d: "Dec 25", w: "Fri" },
    ],
    cta: "Order the Christmas bake",
    full: "The Christmas bake is sold out",
    fullCta: "See other bakes",
    note: "Small batch, until sold out",
    alt: "A Cat Nap Baking cookie box under the Christmas tree",
  },
} as const;

export function ChristmasHero({ locale, batch, href }: { locale: Locale; batch: Batch; href: string }) {
  const c = COPY[locale];
  const soldOut = batch.capacity_boxes - batch.boxes_taken <= 0;

  return (
    <section className="xmas-hero">
      {/* 整块的模糊底 + 右侧清晰原图。unoptimized：直接用原图，不被压到 75% 质量 */}
      <div className="xmas-bg xmas-bg-blur" aria-hidden="true">
        <Image src="/brand/xmas-box.jpg" alt="" fill unoptimized loading="eager"
          style={{ objectFit: "cover", objectPosition: "center 55%" }} />
      </div>
      <div className="xmas-bg xmas-bg-sharp">
        <Image src="/brand/xmas-box.jpg" alt={c.alt} fill unoptimized loading="eager" fetchPriority="high"
          style={{ objectFit: "cover", objectPosition: "center 58%" }} />
      </div>
      <div className="xmas-shade" aria-hidden="true" />

      <div className="xmas-copy">
        <div className="xmas-kicker"><span className="xmas-dot" /> {c.kicker}</div>
        <h1>{c.title}</h1>
        <p className="xmas-accent">{c.accent}</p>
        <p className="xmas-lede">{c.lede}</p>

        <dl className="xmas-facts">
          {c.facts.map((f) => (
            <div key={f.k}><dt>{f.k}</dt><dd>{f.v}</dd></div>
          ))}
        </dl>

        <div className="xmas-days">
          <p>{c.daysLabel}</p>
          <ul>
            {c.days.map((x) => (
              <li key={x.d}><strong>{x.d}</strong><span>{x.w}</span></li>
            ))}
          </ul>
        </div>

        <div className="xmas-cta">
          {soldOut ? (
            <>
              <span className="xmas-soldout">{c.full}</span>
              <Link href={`/${locale}/order`} className="xmas-textlink">{c.fullCta}</Link>
            </>
          ) : (
            <Link href={href} className="xmas-button">
              {c.cta}
              <ArrowUpRight size={17} strokeWidth={1.8} />
            </Link>
          )}
          {!soldOut && <span className="xmas-note">{c.note}</span>}
        </div>
      </div>
    </section>
  );
}
