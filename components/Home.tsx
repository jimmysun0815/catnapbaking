import type { ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight, ChevronRight, Clock3, MapPin, Sparkles, Star } from "lucide-react";
import { content, PICKUP } from "@/lib/content";
import { formatCents } from "@/lib/money";
import { effectivePrice } from "@/lib/data";
import { offeredFlavours } from "@/lib/mix";
import { Header, Footer, type NavUser } from "@/components/SiteChrome";
import { CatMarkLarge } from "@/components/BrandMark";
import { Waitlist } from "@/components/Waitlist";
import { getIsTeaser } from "@/lib/site-mode";
import type { Batch, Flavour, Locale, Product } from "@/lib/types";
import { fmtDay, fmtSlot } from "@/lib/time";
import { batchOrderPath, beforeClose, pickupSpan } from "@/lib/batch-link";
import { isWeChatDay } from "@/lib/pickup";
import { getWeChatContact } from "@/lib/contact";
import { WeChatCard } from "@/components/WeChatCard";

/**
 * 首页 = 安静的茶室编辑感。中英文共用同一套版式，英文是中文的直译。
 *
 * 注意：h1 下方原有一行 .claim-note，写着参照物与每块含糖量，
 * 用于满足 CFIA 对「减糖 70%」这类比较型营养声明的说明要求。
 * 2026-09-18 站主要求移除，合规风险已告知并由站主承担。
 * 2026-12-03 起英文版也直译中文（含「减糖 70%」），同样没有参照物说明。
 * 要恢复就把 content.ts 的 hero.claimFootnote 渲染回 h1 下面。
 */

/** 首页上零散的短句。长段落在 content.ts */
const COPY = {
  zh: {
    kicker: "Richmond · Vancouver / 手工现烤",
    notifyCta: "订阅开业通知",
    recipeLink: "了解我们的配方",
    heroPickup: "取货",
    heroPickupTbd: "时间微信联系",
    heroOrder: "去下单",
    proofRecipe: "独家配方",
    proofTexture: "外脆内软",
    proofOpen: "本期预订中",
    heroAlt: "掰开的巧克力豆曲奇，外缘脆、中心软",
    stickerSoon: <>即将<br />开张</>,
    stickerWeekly: <><span>每周</span><strong>1</strong><span>次烘焙</span></>,
    heroCaption: "夜里的巧克力，白天的茶",
    trustNote: "持牌商用厨房 · 非家庭作坊 · 用料考究 · 吃着放心",
    learnMore: "了解更多",
    flavoursTitle: <>这一期，<br /><i>烤些什么？</i></>,
    flavoursLede: <>口味会轮换，心意不会。<br />每一炉都只做刚刚好的数量。</>,
    flavoursVote: "下一期口味由微信群投票决定",
    flavoursCta: "看本期开单",
    ritualTitle: <>一盒曲奇，<br /><em>慢下来才好吃。</em></>,
    pickupTitle: <>在 Richmond，<br /><em>见一面吧。</em></>,
    pickupSchedule: "固定开单日 · 固定自取日",
    pickupPrice: (p: string) => `${p} 起，`,
    pickupTerms: "6 个及以上整售，不额外收税。",
    pickupLabel: "自取",
    tbd: "开单后公布",
    thisBake: "本期",
    open: "开放预订中",
    full: "本期已满",
    capacity: "限量烘焙 · 售完即止",
    b2bTitle: "企业礼盒定制",
    b2bNote: "10 盒以上单独安排生产",
    waitlistTitle: <>开业之时，<br /><em>第一时间通知您。</em></>,
    waitlistLede: "我们仍在为开业做准备。留下邮箱，开业前将第一时间以邮件通知您，您可随时退订。",
    /** 预热期讲手艺，不讲怎么买 */
    craft: [
      { n: "01", t: "选料", d: "只用我们愿意放在自己茶杯旁边的原料。黄油、面粉、鸡蛋都来自加拿大本地。" },
      { n: "02", t: "配方", d: "把糖收低，让可可、茶香和黄油的味道自己出来。每一款配方都经过反复试验与持续改良。" },
      { n: "03", t: "分享", d: "适合送礼，也适合留一块给明天。" },
    ],
  },
  en: {
    kicker: "Richmond · Vancouver / Baked by hand",
    notifyCta: "Get notified when we open",
    recipeLink: "About our recipe",
    heroPickup: "Pickup",
    heroPickupTbd: "arranged on WeChat",
    heroOrder: "Order",
    proofRecipe: "Our own recipe",
    proofTexture: "Crisp outside, soft inside",
    proofOpen: "Taking orders this bake",
    heroAlt: "A chocolate chip cookie broken in half, crisp at the edge and soft in the middle",
    stickerSoon: <>Opening<br />soon</>,
    stickerWeekly: <><span>baked</span><strong>1×</strong><span>a week</span></>,
    heroCaption: "Chocolate by night, tea by day",
    trustNote: "Licensed commercial kitchen · Not a home bakery · Carefully sourced · Made to be trusted",
    learnMore: "Learn more",
    flavoursTitle: <>This bake,<br /><i>what&apos;s in the oven?</i></>,
    flavoursLede: <>The flavours rotate; the care doesn&apos;t.<br />Every batch is made in just the right amount.</>,
    flavoursVote: "Next bake's flavours are voted on in our WeChat group",
    flavoursCta: "See this week's drop",
    ritualTitle: <>A box of cookies<br /><em>is best enjoyed slowly.</em></>,
    pickupTitle: <>In Richmond,<br /><em>let&apos;s meet.</em></>,
    pickupSchedule: "Fixed order day · Fixed pickup day",
    pickupPrice: (p: string) => `From ${p}. `,
    pickupTerms: "Sold in boxes of 6 or more, no tax added.",
    pickupLabel: "Pickup",
    tbd: "Announced when orders open",
    thisBake: "This bake",
    open: "Open for orders",
    full: "Sold out",
    capacity: "Small batch · until sold out",
    b2bTitle: "Corporate gift boxes",
    b2bNote: "Dedicated bakes for 10+ boxes",
    waitlistTitle: <>When we open,<br /><em>you&apos;ll be the first to know.</em></>,
    waitlistLede: "We're still getting ready to open. Leave your email and we'll let you know before we launch. You can unsubscribe at any time.",
    craft: [
      { n: "01", t: "Ingredients", d: "Only what we'd happily set beside our own cup of tea. Our butter, flour and eggs all come from Canada." },
      { n: "02", t: "Recipe", d: "We turn the sugar down and let the cocoa, tea and butter come through on their own. Every recipe goes through round after round of testing and refinement." },
      { n: "03", t: "Sharing", d: "Made for gifting, and for saving one for tomorrow." },
    ],
  },
} as const;

/** 「$46 起」：这一期能选的口味里最便宜的那一盒（口味价格可能不同） */
function fromPrice(batch: Batch, variant: Product["variants"][number], flavours: Flavour[]): number {
  const offered = offeredFlavours(batch, flavours);
  if (offered.length === 0) return effectivePrice(batch, variant);
  return Math.min(...offered.map((f) => effectivePrice(batch, variant, f.id)));
}

export async function Home({
  locale, batch, batchParam = null, product, flavours, user = null, moreBatches = 0, hero,
}: {
  locale: Locale; batch: Batch | null;
  /** 当前批次在下单链接里的代号。带上它，点进去一定是页面上写的这一批 */
  batchParam?: string | null;
  product: Product; flavours: Flavour[]; user?: NavUser;
  /** 除本周外还开着、可以提前预订的批次数 */
  moreBatches?: number;
  /** 节日期间换掉最上面的头图区（如圣诞）。不传就是常驻首页 */
  hero?: ReactNode;
}) {
  const [isTeaser, wechat] = await Promise.all([getIsTeaser(), getWeChatContact()]);
  const zh = locale === "zh";
  const t = content(locale);
  const c = COPY[locale];
  const remaining = batch ? Math.max(0, batch.capacity_boxes - batch.boxes_taken) : 0;
  const open = batch?.status === "open" && remaining > 0;
  // 版式按每期两个口味设计。这里不截断：批次真挂了三个时宁可换行，
  // 也不要悄悄少显示一个，运营看不出来就成了事故
  // 展示这一期批次勾选的口味，和下单页能选的一致；批次没勾时退回全部上架口味
  const inBatch = flavours.filter((f) => batch?.flavour_ids.includes(f.id));
  const shown = inBatch.length ? inBatch : flavours;
  const firstSlot = batch?.slots[0];
  // 头图按钮：能下单时直接写当前批次和取货日，点进去就是这一批
  const orderable = batch && open && beforeClose(batch) ? batch : null;
  const pickupDays = orderable ? pickupSpan(orderable.slots, locale, fmtDay) : "";

  // 周五写后台设的钟点范围；周末的时段只说「周六、周日具体时间微信联系」
  const timed = batch?.slots.filter((s) => !isWeChatDay(s.starts_at)) ?? [];
  const hasWeekend = !!batch?.slots.some((s) => isWeChatDay(s.starts_at));
  const timedText = timed.length
    ? fmtSlot(timed[0].starts_at, timed[timed.length - 1].ends_at, locale) : "";
  const weekendText = hasWeekend ? (zh ? "周六、周日具体时间微信联系" : "Sat & Sun: time arranged on WeChat") : "";
  const slotWindow = firstSlot
    ? [timedText, weekendText].filter(Boolean).join(zh ? "；" : " · ")
    : c.tbd;

  return (
    <div className="site zh-site">
      <Header locale={locale} anchors user={user} isTeaser={isTeaser} />

      <main>
        {/* ---------------------------------------------------- 主张 */}
        {hero ?? (
        <section className="zh-hero hero-shell">
          <div className="hero-copy">
            <div className="kicker"><span className="kicker-dot" /> {c.kicker}</div>
            <h1>{t.hero.headline}<br /><em>{t.hero.headlineAccent}</em></h1>
            <p className="hero-lede">{t.hero.lead}</p>
            <p className="hero-lede hero-lede-second">{t.hero.leadSecond}</p>

            <div className="hero-cta-row">
              {isTeaser ? (
                <>
                  <a href="#notify" className="order-button">
                    {c.notifyCta}
                    <ArrowUpRight size={16} strokeWidth={1.8} />
                  </a>
                  <a className="text-link" href="#why">{c.recipeLink} <ChevronRight size={15} /></a>
                </>
              ) : orderable ? (
                <Link href={batchOrderPath(locale, batchParam)} className="hero-batch">
                  <span className="hero-batch-text">
                    <strong>{zh ? orderable.name_zh : orderable.name_en}</strong>
                    <span>{c.heroPickup} {pickupDays || c.heroPickupTbd}</span>
                  </span>
                  <span className="hero-batch-go">{c.heroOrder} <ArrowUpRight size={16} strokeWidth={1.8} /></span>
                </Link>
              ) : (
                <Link href={`/${locale}/order`} className="order-button">
                  {t.hero.ctaClosed}
                  <ArrowUpRight size={16} strokeWidth={1.8} />
                </Link>
              )}
            </div>

            <div className="hero-proof">
              <span><Sparkles size={14} /> {c.proofRecipe}</span>
              <span><span className="tiny-divider" /> {c.proofTexture}</span>
              {!isTeaser && batch && open && (
                <span><span className="tiny-divider" /> {c.proofOpen}</span>
              )}
            </div>
          </div>

          <div className="hero-image-frame">
            {/* 首屏 LCP：loading 必须显式 eager，默认的 lazy 会让初次渲染只有金色底 */}
            <Image
              src="/brand/04.jpg"
              alt={c.heroAlt}
              fill
              loading="eager"
              fetchPriority="high"
              sizes="(max-width: 680px) 100vw, (max-width: 1100px) 50vw, 610px"
              style={{ objectFit: "cover", objectPosition: "center" }}
            />
            <div className="image-sticker">
              {isTeaser
                ? <span className="sticker-lines">{c.stickerSoon}</span>
                : c.stickerWeekly}
            </div>
            <div className="hero-caption">
              <span>01 / 03</span>
              <span>{c.heroCaption}</span>
            </div>
          </div>
        </section>
        )}

        {/* ---------------------------------------------------- 01 理念 */}
        <section className="zh-statement section-pad" id="why">
          <div className="section-index">01 <span>/</span> philosophy</div>
          <div className="statement-content">
            <div>
              <p className="eyebrow">{t.statement.eyebrow}</p>
              <h2>
                {t.statement.heading}<br />
                <span>{t.statement.headingAccent}</span><br />
                {t.statement.headingTail}
              </h2>
            </div>
            <div className="statement-right">
              <p>{t.statement.body}</p>
              <p className="muted-note">{c.trustNote}</p>
              <a className="circle-link" href="#ritual" aria-label={c.learnMore}><ArrowUpRight size={19} /></a>
            </div>
          </div>
          <div className="ingredient-marquee" aria-hidden="true">
            <span>CHOCOLATE · TEA · BUTTER · TIME · </span>
            <span>CHOCOLATE · TEA · BUTTER · TIME · </span>
          </div>
        </section>

        {/* ---------------------------------------------------- 02 口味（预热期隐藏） */}
        {!isTeaser && (
        <section className="zh-flavours section-pad" id="lineup">
          <div className="section-heading-row">
            <div>
              <div className="section-index">02 <span>/</span> this bake</div>
              <h2>{c.flavoursTitle}</h2>
            </div>
            <p>{c.flavoursLede}</p>
          </div>

          <div className="flavour-grid">
            {shown.map((f, i) => (
              <article className={`flavour-card flavour-${i}`} key={f.id}>
                <div className="flavour-number">0{i + 1}</div>
                {f.image_url ? (
                  <div className="flavour-photo">
                    <Image src={f.image_url} alt={zh ? f.name_zh : f.name_en} fill
                      sizes="(max-width: 680px) 100vw, 44vw"
                      style={{ objectFit: "cover" }} />
                  </div>
                ) : (
                  <div className="cookie-orb" style={{ background: ["#d7b25e", "#eeceb4"][i] ?? "#d7b25e" }}>
                    <div className="cookie-inner" />
                    <span className="orb-spark">✦</span>
                  </div>
                )}
                <div className="flavour-copy">
                  {/* 中文页副标题是英文名，英文页副标题是中文名 */}
                  <h3>{zh ? f.name_zh : f.name_en}</h3>
                  <p>{zh ? f.name_en : f.name_zh}</p>
                  <small>{zh ? f.desc_zh : f.desc_en}</small>
                </div>
              </article>
            ))}
          </div>

          <div className="flavour-foot">
            <span>{c.flavoursVote}</span>
            <Link href={`/${locale}/order`}>{c.flavoursCta} <ArrowUpRight size={14} /></Link>
          </div>
        </section>
        )}

        {/* ---------------------------------------------------- 03 怎么买 */}
        <section className="zh-ritual" id="ritual">
          <div className="ritual-image">
            <div className="ritual-blob blob-a" />
            <div className="ritual-blob blob-b" />
            <div style={{ position: "relative", zIndex: 2 }}>
              <CatMarkLarge size={300} />
            </div>
          </div>
          <div className="ritual-copy section-pad">
            <div className="section-index">
              {isTeaser ? "02" : "03"} <span>/</span> {isTeaser ? "the craft" : "how it works"}
            </div>
            <h2>{c.ritualTitle}</h2>
            <div className="ritual-steps">
              {(isTeaser ? c.craft : t.how.steps).map((s) => (
                <div key={s.n}>
                  <span>{s.n}</span>
                  <p><strong>{s.t}</strong><br />{s.d}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------- 04 取货（预热期隐藏） */}
        {!isTeaser && (
        <section className="zh-pickup section-pad" id="pickup">
          <div className="pickup-left">
            <div className="section-index">04 <span>/</span> come by</div>
            <h2>{c.pickupTitle}</h2>
            <p>
              {c.pickupSchedule}<br />
              {batch ? c.pickupPrice(formatCents(fromPrice(batch, product.variants[0], flavours), locale)) : ""}
              {c.pickupTerms}
            </p>
            {moreBatches > 0 && (
              <Link href={`/${locale}/order#more-batches`} className="text-link pickup-more">
                {zh ? "后面几期也可以提前预订" : "Later weeks are open for pre-order too"} <ChevronRight size={15} />
              </Link>
            )}
          </div>
          <div className="pickup-cards">
            <div className="pickup-card">
              <MapPin size={18} />
              <span>{c.pickupLabel}</span>
              <strong>{zh ? PICKUP.label_zh : PICKUP.label_en}</strong>
              <a className="pickup-addr" href={PICKUP.mapUrl}
                 target="_blank" rel="noopener noreferrer">
                {PICKUP.address}
              </a>
              <small>{slotWindow}</small>
            </div>
            <div className="pickup-card">
              <Clock3 size={18} />
              <span>{c.thisBake}</span>
              <strong>{open ? c.open : c.full}</strong>
              <small>{batch ? c.capacity : c.tbd}</small>
            </div>
            <div className="pickup-card pickup-card-dark">
              <Star size={18} />
              <span>B2B</span>
              <strong>{c.b2bTitle}</strong>
              <small>{c.b2bNote}</small>
            </div>
          </div>
        </section>
        )}

        {/* ---------------------------------------------------- 预热期：留邮箱 */}
        {isTeaser && (
        <section className="zh-waitlist section-pad" id="notify">
          <div className="section-index">03 <span>/</span> stay in touch</div>
          <h2>{c.waitlistTitle}</h2>
          <p className="waitlist-lede">{c.waitlistLede}</p>
          <Waitlist locale={locale} source={`home-${locale}`} />
        </section>
        )}

        {/* ---------------------------------------------------- 最后：加微信（后台没填微信号和二维码时不出现） */}
        {(wechat.wechatId || wechat.wechatQrUrl) && (
        <section className="zh-wechat section-pad" id="wechat">
          <div className="wechat-copy">
            <div className="section-index">{isTeaser ? "04" : "05"} <span>/</span> say hi</div>
            <h2>{zh ? <>加个微信，<em>慢慢聊</em></> : <>Say hi on <em>WeChat</em></>}</h2>
            <p>
              {zh
                ? "取货时间、企业礼盒、不知道选哪个口味，都可以来微信找我们～ 我们一般当天就会回你。"
                : "Pickup times, gift boxes for your team, or just which flavour to try — message us on WeChat. We usually reply the same day."}
            </p>
          </div>
          <WeChatCard wechatId={wechat.wechatId} qrUrl={wechat.wechatQrUrl} locale={locale} bare />
        </section>
        )}
      </main>

      <Footer locale={locale} isTeaser={isTeaser} />
    </div>
  );
}
