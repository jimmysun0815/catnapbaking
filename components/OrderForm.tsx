"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Minus, Plus } from "lucide-react";
import { formatCents } from "@/lib/money";
import { normalizeCouponCode } from "@/lib/coupon-code";
import { fmtDay, fmtTimeRange } from "@/lib/time";
import {
  pickupEarliest, PICKUP_LATER, PICKUP_LATER_LABEL, PICKUP_TIME_BY_WECHAT, fmtPickup, isWeChatDay,
} from "@/lib/pickup";
import type { PriceInfo } from "@/lib/pricing";
import type { Batch, Flavour, Locale, Product } from "@/lib/types";
import { lineKey, mixComponents, mixLabel, offeredFlavours, splitMix } from "@/lib/mix";
import { FlavourDialog, type FlavourDetail } from "./FlavourDialog";
import { batchOrderPath } from "@/lib/batch-link";
import { estimateDiscount, percentPrice, type LinkedCoupon } from "@/lib/promo-link";

type Props = {
  locale: Locale;
  batch: Batch;
  /** 本期在售的全部商品。只有一个时不显示商品标题，和原来一样 */
  products: Product[];
  flavours: Flavour[];
  /** 每一行（规格 + 口味，键见 lib/mix.ts 的 lineKey）的实付价和划线原价，服务端按 lib/pricing.ts 算好传下来 */
  pricing: Record<string, PriceInfo>;
  /** 从优惠码链接进来、且这张券现在能用：预填码，价格按折后显示 */
  linkedCoupon?: LinkedCoupon | null;
  signedIn?: boolean;
  /** 能不能选 Interac e-Transfer。adminOnly = 还没对外开放，只有管理员看得到（测试） */
  etransfer?: { show: boolean; adminOnly: boolean };
  /** 正在预订的不是本周批次时，链接里的批次参数（登录后要回到同一批） */
  batchLink?: string | null;
  prefill?: { name: string; phone: string; email: string };
  /** 从支付页退回来时给顾客的一句交代 */
  notice?: string | null;
  t: {
    subtotal: string; pickTime: string; slotFull: string;
    checkout: string; soldOut: string; gstNote: string;
  };
};

/** 还差哪一步。按页面从上到下的顺序，只报最靠前的一项 */
type Missing = "boxes" | "over" | "slot" | "contact" | null;

type Saved = {
  qty: Record<string, number>; slotId: string;
  name: string; phone: string; email: string; gift: string; coupon: string;
};

/**
 * 购物车里的一行 = 规格 + 口味。同一个规格可以按口味分别选数量
 * （一盒巧克力、一盒桂花是两行）。不分口味的商品口味段留空。
 */
const parseKey = (key: string) => {
  const i = key.indexOf("|");
  return { variantId: key.slice(0, i), flavourId: key.slice(i + 1) };
};

/** 购物车草稿存在 sessionStorage 里的键。成功页按这个前缀清掉 */
export const CART_KEY_PREFIX = "catnap-cart:";

const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
const phoneOk = (v: string) => v.replace(/\D/g, "").length >= 7;

export function OrderForm({
  locale, batch, products, flavours, pricing, linkedCoupon = null, t, signedIn = false, prefill, notice = null, etransfer, batchLink = null,
}: Props) {
  const zh = locale === "zh";
  const router = useRouter();
  const infoOf = (key: string, fallback: number): PriceInfo =>
    pricing[key] ?? { price: fallback, original: null, percentOff: 0 };

  // 能选的口味 = 这一期批次勾选的口味（规则见 lib/mix.ts，结账接口用同一份）。
  // 混装排在里面时，一盒按其他口味平分
  const batchFlavours = offeredFlavours(batch, flavours);
  const components = mixComponents(batchFlavours);
  // 连口味库都是空的才退回到只选数量
  const byFlavour = batchFlavours.length > 0;
  // 所有能买的行
  const lines = products.flatMap((p) => p.variants.flatMap((v) =>
    byFlavour
      ? batchFlavours.map((f) => ({ key: lineKey(v.id, f.id), variant: v, flavour: f as Flavour | null }))
      : [{ key: lineKey(v.id), variant: v, flavour: null as Flavour | null }]
  ));
  const [qty, setQty] = useState<Record<string, number>>({});
  const [slotIdRaw, setSlotId] = useState("");
  // Stripe 缺席，联系方式改由我们自己收；接入后可改回由结账页收集
  const [name, setName] = useState(prefill?.name ?? "");
  const [phone, setPhone] = useState(prefill?.phone ?? "");
  const [email, setEmail] = useState(prefill?.email ?? "");
  const [gift, setGift] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [coupon, setCoupon] = useState(linkedCoupon?.code ?? "");
  const [payMethod, setPayMethod] = useState<"stripe" | "etransfer">("stripe");
  const [couponState, setCouponState] = useState<
    { ok: boolean; message: string; discount: number } | null
  >(null);
  const [couponBusy, setCouponBusy] = useState(false);
  // 券码或数量一变就加一。校验结果回来时号对不上，说明顾客在等结果的时候改了码或数量，
  // 旧结果丢掉，否则上一次的「无效」会显示在已经改对的码下面
  const couponSeq = useRef(0);
  useEffect(() => { couponSeq.current++; }, [coupon, qty]);
  // 点过结账或离开过输入框之后才报错，不在顾客还没开始填的时候就满屏红字
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [restored, setRestored] = useState(false);

  const boxesRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLFieldSetElement>(null);
  const contactRef = useRef<HTMLFieldSetElement>(null);

  const cartKey = `${CART_KEY_PREFIX}${batch.id}`;

  // ---- 草稿恢复 ----
  // 结账要先登录，登录要跳走（Google）或切去邮箱 App 看验证码。
  // 不存的话回来时数量、时段、联系方式全没了，手机上等于从头再填一遍。
  // 放在 effect 里读：服务端渲染时没有 sessionStorage，首屏必须和服务端一致
  /* eslint-disable react-hooks/set-state-in-effect -- 草稿只存在于浏览器，只能挂载后再灌进 state；
     用惰性初始值读的话首屏会和服务端渲染对不上 */
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(cartKey);
      if (raw) {
        const s = JSON.parse(raw) as Partial<Saved>;
        // 只恢复现在还买得到的行：规格已下架、口味这期不卖的都丢掉
        const ok = new Set(lines.map((l) => l.key));
        setQty(Object.fromEntries(
          Object.entries(s.qty ?? {}).filter(([k, n]) => ok.has(k) && Number.isInteger(n) && n > 0)
        ));
        if (s.slotId) setSlotId(s.slotId);
        // 账户里已有的资料优先，草稿只补空白
        if (s.name) setName((v) => v || s.name!);
        if (s.phone) setPhone((v) => v || s.phone!);
        if (s.email) setEmail((v) => v || s.email!);
        if (s.gift) setGift(s.gift);
        // 链接带来的码优先，不被上次草稿里的码盖掉
        if (s.coupon && !linkedCoupon) setCoupon(s.coupon);
      }
    } catch { /* 隐私模式下 sessionStorage 可能不可用，当没存过 */ }
    setRestored(true);
    // 只在挂载时读一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!restored) return;
    try {
      const s: Saved = { qty, slotId: slotIdRaw, name, phone, email, gift, coupon };
      sessionStorage.setItem(cartKey, JSON.stringify(s));
    } catch { /* 同上 */ }
  }, [restored, cartKey, qty, slotIdRaw, name, phone, email, gift, coupon]);

  // 从 Stripe 结账页按返回键回来时，浏览器会把整页连同「处理中…」的状态原样恢复，
  // 按钮就永远按不动了。页面从往返缓存里出来时把它解开
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) setBusy(false); };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  const remaining = Math.max(0, batch.capacity_boxes - batch.boxes_taken);
  const boxes = Object.values(qty).reduce((a, b) => a + b, 0);

  // 链接带来的券还在用（顾客没把码改掉）。百分比券且没有门槛时，每盒都直接显示折后价
  const linkActive = !!linkedCoupon && normalizeCouponCode(coupon) === linkedCoupon.code;
  const linkPct = linkActive && linkedCoupon?.kind === "percent" && linkedCoupon.minSubtotalCents === 0
    ? linkedCoupon.percentOff ?? 0 : 0;
  /** 展示用的价格：带着百分比券时原价划线、显示折后价。小计仍按券前价算，折扣在合计里单列 */
  const showInfo = (i: PriceInfo): PriceInfo => {
    if (!linkPct) return i;
    const regular = i.original ?? i.price;
    const price = percentPrice(i.price, linkPct);
    return { price, original: regular, percentOff: Math.round((1 - price / regular) * 100) };
  };

  // 点口味名字弹出的介绍框。只记住是哪一行，内容每次渲染现算，「已选几盒」才会跟着变
  const [openLine, setOpenLine] = useState<{ key: string; variantId: string; flavourId: string } | null>(null);
  const openDetail: FlavourDetail | null = (() => {
    if (!openLine) return null;
    const v = products.flatMap((p) => p.variants).find((x) => x.id === openLine.variantId);
    const f = batchFlavours.find((x) => x.id === openLine.flavourId);
    if (!v || !f) return null;
    return {
      flavour: f,
      mixText: f.is_mix ? mixLabel(splitMix(v.cookie_count, components), locale) : null,
      parts: f.is_mix ? components : [],
      price: showInfo(infoOf(openLine.key, v.price_cents)),
      variantName: zh ? v.name_zh : v.name_en,
      inCart: qty[openLine.key] ?? 0,
      canAdd: boxes < remaining,
    };
  })();
  const subtotal = lines.reduce(
    (sum, l) => sum + (qty[l.key] ?? 0) * infoOf(l.key, l.variant.price_cents).price, 0
  );
  // 还没校验完时先按券的规则估一个，页面上的合计不会先显示原价再跳；校验结果回来以它为准
  const discount = couponState ? (couponState.ok ? couponState.discount : 0)
    : linkActive && linkedCoupon ? estimateDiscount(linkedCoupon, subtotal) : 0;
  const total = Math.max(subtotal - discount, 0);
  const overCapacity = boxes > remaining;

  // 选中的时段如果在刷新库存后满了，就当没选
  // 「之后联系约时间」不占时段名额，永远可选
  const later = slotIdRaw === PICKUP_LATER;
  const slot = batch.slots.find((s) => s.id === slotIdRaw && s.orders_taken < s.max_orders);
  const slotId = later ? PICKUP_LATER : slot?.id ?? "";
  const pickupText = later ? (zh ? PICKUP_LATER_LABEL.zh : PICKUP_LATER_LABEL.en)
    : slot ? fmtPickup(slot, locale) : "";

  const nameValid = name.trim().length > 0;
  const contactOk = nameValid && phoneOk(phone) && emailOk(email);

  const missing: Missing =
    boxes === 0 ? "boxes"
    : overCapacity ? "over"
    : !slotId ? "slot"
    : !contactOk ? "contact"
    : null;

  function bump(id: string, delta: number) {
    setQty((q) => ({ ...q, [id]: Math.max(0, (q[id] ?? 0) + delta) }));
    // 数量一变，门槛和折扣都可能不同，之前的校验结果作废
    setCouponState(null);
    setError(null);
  }

  /** 购物车里数量大于 0 的行，结账和优惠码校验都用它 */
  const cartItems = () => lines
    .filter((l) => (qty[l.key] ?? 0) > 0)
    .map((l) => ({ ...parseKey(l.key), quantity: qty[l.key] }))
    .map((i) => ({ variantId: i.variantId, quantity: i.quantity, flavourId: i.flavourId || null }));

  async function applyCoupon() {
    const code = normalizeCouponCode(coupon);
    if (!code || boxes === 0) return;
    const seq = couponSeq.current;
    setCouponBusy(true);
    try {
      const res = await fetch("/api/coupon/preview", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, locale, batchId: batch.id, items: cartItems() }),
      });
      const d = await res.json();
      if (seq !== couponSeq.current) return;
      setCouponState({ ok: !!d.ok, message: d.message ?? "", discount: d.discount ?? 0 });
    } catch {
      if (seq !== couponSeq.current) return;
      setCouponState({ ok: false, message: zh ? "校验失败，请重试" : "Could not check the code", discount: 0 });
    } finally {
      if (seq === couponSeq.current) setCouponBusy(false);
    }
  }

  // 链接带来的码：选好数量就自动应用，改数量后自动重新校验
  useEffect(() => {
    if (!linkActive || boxes === 0 || couponState || couponBusy) return;
    const id = setTimeout(() => { void applyCoupon(); }, 400);
    return () => clearTimeout(id);
    // applyCoupon 每次渲染都是新函数，放进依赖会每次渲染都重排
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkActive, boxes, qty, couponState, couponBusy]);

  /** 接口返回的是内部错误码，翻成顾客看得懂、知道下一步怎么办的话 */
  function explain(code: string | undefined, left?: number): string {
    switch (code) {
      case "not enough capacity":
        return (left ?? 0) > 0
          ? (zh
              ? `手慢了一步，现在最多还能下 ${left} 盒。请调整数量后再试。`
              : `Just missed it — only ${left} more can be ordered right now. Adjust your quantity and try again.`)
          : (zh ? "本期已经售罄了，下一期开单时再来。" : "This drop has sold out. Catch the next one.");
      case "all held":
        return zh
          ? "本期暂时售罄：最后几盒正在其他顾客的结账中。如果有人没完成付款，名额会重新放出来，可以过一会儿再试。"
          : "Sold out for now — the last boxes are in other customers' checkouts. If someone doesn't finish paying, spots reopen, so try again in a bit.";
      case "slot unavailable":
        return zh ? "这一天刚刚被约满了，请换一天。" : "That pickup day just filled up. Please pick another.";
      case "batch not open":
      case "ordering closed":
        return zh ? "本期已经截单了，下一期开单时再来。" : "This drop has closed. Catch the next one.";
      case "payment unavailable":
        return zh
          ? "支付页面暂时打不开，名额没有被占用。请稍后再试一次。"
          : "We couldn't open the payment page. Nothing was reserved — please try again shortly.";
      case "unknown flavour":
        return zh ? "有口味这一期不卖了，请刷新页面重新选择。" : "One of those flavours isn't available any more. Refresh and choose again.";
      case "invalid request":
        return zh ? "请检查姓名、手机和邮箱是否填写正确。" : "Please check your name, phone and email.";
      default:
        return zh ? "下单没有成功，请再试一次。" : "That didn't go through. Please try again.";
    }
  }

  async function checkout() {
    setBusy(true); setError(null);
    let leaving = false;
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          locale, batchId: batch.id, slotId,
          contact: { name: name.trim(), phone: phone.trim(), email: email.trim(), giftMessage: gift.trim() || null },
          // 链接带来的码在自动校验回来之前就点了结账，也照样带上；结账接口会再校验一次
          couponCode: couponState?.ok || (linkActive && !couponState) ? normalizeCouponCode(coupon) : null,
          items: cartItems(),
          paymentMethod: etransfer?.show ? payMethod : "stripe",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && data.loginRequired) {
        // 登录完回到同一批（提前预订后面批次时带着 ?batch=）
        const back = encodeURIComponent(batchOrderPath(locale, batchLink ?? null));
        leaving = true;
        router.push(`/${locale}/login?next=${back}`);
        return;
      }
      if (res.status === 409 && data.error === "coupon_rejected") {
        setCouponState({ ok: false, message: data.message, discount: 0 });
        setError(data.message);
        return;
      }
      if (!res.ok) {
        setError(explain(data.error, data.remaining));
        if (data.error === "slot unavailable") setSlotId("");
        // 库存变了，把页面上的余量和时段刷新成最新的
        if (res.status === 409) router.refresh();
        return;
      }
      if (data.url) {
        // 跳转期间按钮保持「处理中」。提前解开的话，网慢时顾客会再点一次，下出两单
        leaving = true;
        window.location.assign(data.url);
      } else {
        setError(explain(undefined));
      }
    } catch {
      setError(zh ? "网络好像断了，请检查后再试。" : "Looks like you're offline. Check your connection and try again.");
    } finally {
      if (!leaving) setBusy(false);
    }
  }

  /**
   * 结账按钮始终可以点。信息没填完时不是灰着不理人，
   * 而是带顾客去缺的那一栏 —— 手机上表单很长，灰按钮不会告诉你差在哪。
   */
  function onCta() {
    if (busy) return;
    if (!missing) { void checkout(); return; }
    const target =
      missing === "slot" ? slotRef.current
      : missing === "contact" ? contactRef.current
      : boxesRef.current;
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (missing === "contact") {
      setTouched({ name: true, phone: true, email: true });
      const id = !nameValid ? "c-name" : !phoneOk(phone) ? "c-phone" : "c-email";
      // 等滚动落定再聚焦，否则键盘弹出会把滚动打断
      setTimeout(() => document.getElementById(id)?.focus({ preventScroll: true }), 350);
    }
  }

  const ctaLabel = busy ? (zh ? "处理中…" : "Working…")
    : missing === "boxes" ? (zh ? "先选数量" : "Choose your boxes")
    : missing === "over" ? (zh ? "数量超出余量" : "Reduce quantity")
    : missing === "slot" ? (zh ? "选择取货日期" : "Pick a pickup day")
    : missing === "contact" ? (zh ? "填写取货联系人" : "Add pickup contact")
    : signedIn ? t.checkout
    : zh ? "登录并结账" : "Sign in & check out";

  if (remaining <= 0) {
    return <p className="notice-box" style={{ marginTop: 40 }}>{t.soldOut}</p>;
  }

  const fieldError = (key: "name" | "phone" | "email") => {
    if (!touched[key]) return null;
    if (key === "name" && !nameValid) return zh ? "请填写取货人姓名" : "Please add a name";
    if (key === "phone" && !phoneOk(phone)) return zh ? "请填写能联系到你的手机号" : "Please add a phone number we can reach";
    if (key === "email" && !emailOk(email)) return zh ? "邮箱格式好像不对" : "That email doesn't look right";
    return null;
  };
  const touch = (key: string) => setTouched((s) => ({ ...s, [key]: true }));

  return (
    <>
      <FlavourDialog locale={locale} detail={openDetail}
        onClose={() => setOpenLine(null)}
        onAdd={() => { if (openLine) bump(openLine.key, 1); setOpenLine(null); }} />
      {notice && <p className="notice-box" style={{ marginTop: 32 }} role="status">{notice}</p>}

      <div className="order-grid">
        <div>
          {/* 规格与数量 */}
          <div className="variant-list" ref={boxesRef}>
            {/* 顾客最常问「最后会不会再加税」，在选数量的地方就说清楚 */}
            <p className="tax-free-note">
              <b>{zh ? "免税" : "Tax-free"}</b>
              {zh
                ? "标价就是到手价。整盒曲奇免 GST，结账时不会再加任何税费。"
                : "The price you see is the price you pay. Boxed cookies are GST zero-rated, so no tax is added at checkout."}
            </p>
            {linkActive && linkedCoupon && (
              <p className="tax-free-note promo-note">
                <b>{zh ? "优惠" : "Promo"}</b>
                <span>{promoText(linkedCoupon, locale, !!linkPct)}</span>
              </p>
            )}
            {products.map((p) => (
              <section key={p.id} className="product-block">
                {/* 只卖一种商品时不加标题，页面和以前一样干净 */}
                {products.length > 1 && (
                  <header className="product-head">
                    {p.image_url && (
                      // 图片来自后台上传的存储桶，尺寸很小，不值得为它配 next/image 的域名白名单
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.image_url} alt="" className="product-thumb" loading="lazy" />
                    )}
                    <div>
                      <h2 className="product-name">{zh ? p.name_zh : p.name_en}</h2>
                      {(zh ? p.desc_zh : p.desc_en) && (
                        <p className="product-desc">{zh ? p.desc_zh : p.desc_en}</p>
                      )}
                    </div>
                  </header>
                )}
                {p.variants.map((v) => {
                  // 各口味价格一样时，价格只在规格那一行写一次；不一样时每个口味各写各的，规格行写最低价「起」
                  const rowKeys = byFlavour ? batchFlavours.map((f) => lineKey(v.id, f.id)) : [lineKey(v.id)];
                  const rowInfos = rowKeys.map((k) => showInfo(infoOf(k, v.price_cents)));
                  const uniform = rowInfos.every((r) =>
                    r.price === rowInfos[0].price && r.original === rowInfos[0].original);
                  const info = uniform ? rowInfos[0] : rowInfos.reduce((a, b) => (b.price < a.price ? b : a));
                  const vName = zh ? v.name_zh : v.name_en;
                  const stepper = (key: string, label: string) => {
                    const n = qty[key] ?? 0;
                    return (
                      <div className="stepper">
                        <button type="button" onClick={() => bump(key, -1)} disabled={n === 0}
                          aria-label={zh ? `减少${label}` : `Fewer ${label}`}>
                          <Minus size={15} />
                        </button>
                        <output aria-live="polite">{n}</output>
                        {/* 加到余量就封顶，不让顾客先加超再被提示减回去 */}
                        <button type="button" onClick={() => bump(key, 1)} disabled={boxes >= remaining}
                          aria-label={zh ? `增加${label}` : `More ${label}`}>
                          <Plus size={15} />
                        </button>
                      </div>
                    );
                  };
                  return (
                    <div key={v.id} className="variant-row">
                      <div className="variant-head">
                        <div>
                          <div className="variant-name">{vName}</div>
                          <div className="variant-sub">
                            {zh ? `每盒 ${v.cookie_count} 块` : `${v.cookie_count} cookies`}
                          </div>
                          {/* 促销：原价划线放在名称下面，手机上右侧只够放现价和加减号 */}
                          {uniform && info.original != null && (
                            <div className="variant-sale">
                              <s>{formatCents(info.original, locale)}</s>
                              <b>{zh ? `省 ${info.percentOff}%` : `${info.percentOff}% off`}</b>
                            </div>
                          )}
                        </div>
                        <div className="variant-controls">
                          <span className={`variant-price ${uniform && info.original != null ? "is-sale" : ""}`}>
                            {formatCents(info.price, locale)}
                            {byFlavour && <small>{uniform ? (zh ? " / 盒" : " / box") : (zh ? " 起" : " & up")}</small>}
                          </span>
                          {!byFlavour && stepper(lineKey(v.id), vName)}
                        </div>
                      </div>

                      {/* 每个口味一行，各自选几盒。想要一盒巧克力一盒桂花，就两行各加一 */}
                      {byFlavour && (
                        <div className="flavour-rows">
                          {batchFlavours.map((f) => {
                            const fName = zh ? f.name_zh : f.name_en;
                            const key = lineKey(v.id, f.id);
                            const fi = showInfo(infoOf(key, v.price_cents));
                            return (
                              <div key={f.id} className="flavour-row">
                                {/* 名字和小圆图都能点，弹出这个口味的大图和介绍 */}
                                <button type="button" className="flavour-row-open"
                                  onClick={() => setOpenLine({ key, variantId: v.id, flavourId: f.id })}
                                  aria-haspopup="dialog"
                                  aria-label={zh ? `看看${fName}的介绍` : `About ${fName}`}>
                                  {f.image_url && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={f.image_url} alt="" className="flavour-dot" loading="lazy" />
                                  )}
                                  <span className="flavour-row-name">
                                    <span className="flavour-row-link">{fName}</span>
                                  {/* 混装写清楚一盒里各几块 */}
                                    {f.is_mix && (
                                      <small className="flavour-row-sub">
                                        {mixLabel(splitMix(v.cookie_count, components), locale)}
                                      </small>
                                    )}
                                  </span>
                                </button>
                                {!uniform && (
                                  <span className={`flavour-row-price ${fi.original != null ? "is-sale" : ""}`}>
                                    {fi.original != null && <s>{formatCents(fi.original, locale)}</s>}
                                    {formatCents(fi.price, locale)}
                                  </span>
                                )}
                                {stepper(key, `${vName} ${fName}`)}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </section>
            ))}
            {boxes >= remaining && boxes > 0 && !overCapacity && (
              <p className="summary-meta" style={{ marginTop: 12 }}>
                {zh ? "已经加到这一期能订的上限了。" : "That's the most we can bake for this drop."}
              </p>
            )}
          </div>

          {/* 自取时段 */}
          <fieldset className="form-section" ref={slotRef}>
            <legend className="slot-legend">{t.pickTime}</legend>
            <p className="summary-meta" style={{ margin: "0 0 12px" }}>
              {pickupEarliest(batch.slots.map((s) => s.starts_at), zh ? "zh" : "en")}{zh ? "。" : "."}
            </p>
            {/* 周五按后台设的时段显示钟点；周六周日每天一个选项，具体几点微信约 */}
            <div className="slot-grid">
              {batch.slots.map((s) => {
                const full = s.orders_taken >= s.max_orders;
                const selected = slotId === s.id;
                return (
                  <label key={s.id}
                    className={`slot ${selected ? "slot-selected" : ""} ${full ? "slot-full" : ""}`}>
                    <input type="radio" name="slot" value={s.id} disabled={full}
                      checked={selected} onChange={() => { setSlotId(s.id); setError(null); }}
                      className="slot-input" />
                    <span className="slot-day">{fmtDay(s.starts_at, locale)}</span>
                    <span className="slot-time">
                      {isWeChatDay(s.starts_at)
                        ? (zh ? PICKUP_TIME_BY_WECHAT.zh : PICKUP_TIME_BY_WECHAT.en)
                        : fmtTimeRange(s.starts_at, s.ends_at, locale)}
                    </span>
                    {/* 不显示还剩几个位置，只在约满时标出来 */}
                    {full && <span className="slot-left">{t.slotFull}</span>}
                  </label>
                );
              })}
              <label className={`slot ${later ? "slot-selected" : ""}`}>
                <input type="radio" name="slot" value={PICKUP_LATER}
                  checked={later} onChange={() => { setSlotId(PICKUP_LATER); setError(null); }}
                  className="slot-input" />
                <span className="slot-day">{zh ? "暂不确定" : "Not sure yet"}</span>
                <span className="slot-time">{zh ? PICKUP_LATER_LABEL.zh : PICKUP_LATER_LABEL.en}</span>
              </label>
            </div>
          </fieldset>

          {/* 联系方式：没有 Stripe 结账页代收，只能自己问 */}
          <fieldset className="form-section" ref={contactRef}>
            <legend className="slot-legend">{zh ? "取货联系人" : "Who's picking up"}</legend>
            <div className="contact-grid">
              <div>
                <label className="auth-field-label" htmlFor="c-name">{zh ? "姓名" : "Name"}</label>
                <input id="c-name" name="name" className="field" value={name} autoComplete="name"
                  enterKeyHint="next" aria-invalid={!!fieldError("name")}
                  onChange={(e) => setName(e.target.value)} onBlur={() => touch("name")} />
                {fieldError("name") && <p className="field-error">{fieldError("name")}</p>}
              </div>
              <div>
                <label className="auth-field-label" htmlFor="c-phone">{zh ? "手机" : "Phone"}</label>
                <input id="c-phone" name="tel" type="tel" className="field" value={phone}
                  inputMode="tel" autoComplete="tel" enterKeyHint="next"
                  aria-invalid={!!fieldError("phone")}
                  onChange={(e) => setPhone(e.target.value)} onBlur={() => touch("phone")}
                  placeholder="604-555-0100" />
                {fieldError("phone") && <p className="field-error">{fieldError("phone")}</p>}
              </div>
              <div className="contact-wide">
                <label className="auth-field-label" htmlFor="c-email">{zh ? "邮箱（收据和取货提醒发这里）" : "Email (receipt and pickup reminder)"}</label>
                <input id="c-email" name="email" className="field" value={email} type="email"
                  inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off"
                  spellCheck={false} enterKeyHint="next" aria-invalid={!!fieldError("email")}
                  onChange={(e) => setEmail(e.target.value)} onBlur={() => touch("email")}
                  placeholder="you@example.com" />
                {fieldError("email") && <p className="field-error">{fieldError("email")}</p>}
              </div>
              <div className="contact-wide">
                <label className="auth-field-label" htmlFor="c-gift">{zh ? "礼品留言（选填）" : "Gift message (optional)"}</label>
                <input id="c-gift" name="gift" className="field" value={gift} maxLength={200}
                  enterKeyHint="done" autoComplete="off"
                  onChange={(e) => setGift(e.target.value)} />
              </div>
            </div>
          </fieldset>
        </div>

        {/* 结算 */}
        <aside className="summary">
          <div className="coupon-box">
            <label htmlFor="coupon">{zh ? "优惠码" : "Promo code"}</label>
            <div className="coupon-row">
              <input id="coupon" name="coupon" className="field" value={coupon} autoComplete="off"
                autoCapitalize="characters" autoCorrect="off" spellCheck={false} enterKeyHint="go"
                placeholder={zh ? "有就填，没有留空" : "Optional"}
                onKeyDown={(e) => {
                  // 拼音输入法按回车是「把字母上屏」，不是提交。这时输入框里还是半成品，
                  // 拿去校验必然「无效」
                  if (e.key !== "Enter" || e.nativeEvent.isComposing || e.keyCode === 229) return;
                  e.preventDefault(); void applyCoupon();
                }}
                // 输入时不改写内容（输入法组字中途改值会打乱上屏），大写只靠样式显示，
                // 校验和提交时再统一整理
                onChange={(e) => { setCoupon(e.target.value); setCouponState(null); setCouponBusy(false); }} />
              <button type="button" className="coupon-apply"
                onClick={applyCoupon} disabled={!normalizeCouponCode(coupon) || boxes === 0 || couponBusy}>
                {couponBusy ? (zh ? "校验中" : "Checking") : (zh ? "应用" : "Apply")}
              </button>
            </div>
            {coupon.trim() && boxes === 0 && (
              <p className="summary-meta">{zh ? "先选好数量，再应用优惠码。" : "Choose your boxes first, then apply the code."}</p>
            )}
            {couponState && (
              <p className={couponState.ok ? "coupon-ok" : "coupon-bad"} role="status">
                {couponState.ok
                  ? `${couponState.message} −${formatCents(couponState.discount, locale)}`
                  : couponState.message}
              </p>
            )}
          </div>

          {discount > 0 && (
            <>
              <div className="summary-line">
                <span>{zh ? "小计" : "Subtotal"}</span>
                <span>{formatCents(subtotal, locale)}</span>
              </div>
              <div className="summary-line summary-line-off">
                <span>{zh ? "优惠" : "Discount"}</span>
                <span>−{formatCents(discount, locale)}</span>
              </div>
            </>
          )}

          <div className="summary-total">
            <span>{discount > 0 ? (zh ? "应付" : "Total") : t.subtotal}</span>
            <strong>{formatCents(total, locale)}</strong>
          </div>
          <div className="summary-meta">{zh ? "免税，不另加税费" : "Tax-free — nothing added"}</div>
          <div className="summary-meta">
            {zh ? `${boxes} 盒` : `${boxes} ${boxes === 1 ? "box" : "boxes"}`}
          </div>
          {pickupText && (
            <div className="summary-meta">
              {zh ? "自取 " : "Pickup "}{pickupText}
            </div>
          )}

          {overCapacity && (
            <p className="alert">
              {zh ? "这一期剩下的不够这么多盒了，请减少一点。" : "We can't bake quite that many this drop — please take a few less."}
            </p>
          )}

          {/* 付款方式。e-Transfer 没对外开放时只有管理员看得到 */}
          {etransfer?.show && (
            <fieldset className="pay-methods">
              <legend>
                {zh ? "付款方式" : "Payment"}
                {etransfer.adminOnly && <span className="pay-admin-tag">{zh ? "仅管理员可见 · 测试中" : "Admin only · testing"}</span>}
              </legend>
              {([
                ["stripe", zh ? "信用卡 / 支付宝" : "Card / Alipay", zh ? "跳转到安全结账页付款" : "Pay on the secure checkout page"],
                ["etransfer", "Interac e-Transfer", zh ? "用网银转账，到账后自动确认" : "Bank transfer, confirmed automatically"],
              ] as const).map(([value, label, sub]) => (
                <label key={value} className={`pay-method ${payMethod === value ? "is-selected" : ""}`}>
                  <input type="radio" name="pay" value={value} checked={payMethod === value}
                    onChange={() => setPayMethod(value)} />
                  <span><b>{label}</b><small>{sub}</small></span>
                </label>
              ))}
            </fieldset>
          )}

          <button type="button" className={`summary-cta ${missing ? "is-waiting" : ""}`}
            onClick={onCta} disabled={busy}>
            {ctaLabel}
          </button>

          {!signedIn && (
            <p className="summary-note" style={{ borderTop: 0, marginTop: 12, paddingTop: 0 }}>
              {zh
                ? "结账前需要登录，你选好的内容会保留，登录后回到这里继续。"
                : "You'll sign in before paying. Your selections are kept and waiting when you're back."}
            </p>
          )}

          {error && <p className="alert" role="alert">{error}</p>}

          <p className="summary-note">
            {etransfer?.show && payMethod === "etransfer"
              ? (zh
                  ? "下一步会告诉你转账金额和备注。名额保留 12 小时（不晚于截单），未付款自动释放。"
                  : "Next you'll see the exact amount and message to send. Your spot is held for 12 hours (until the batch closes at the latest).")
              : (zh
                  ? "结账页支持信用卡和支付宝。名额在结账时锁定 30 分钟，未付款自动释放。"
                  : "Card or Alipay at checkout. Your spot is held for 30 minutes.")}
            <br />{t.gstNote}
            <br />
            {/* 截单后不退、没来取货保留两天，这些规则在结账前要让顾客看得到 */}
            {zh ? "结账即表示你同意" : "By checking out you agree to our "}
            <a href={`/${locale}/terms`} target="_blank" rel="noopener">{zh ? "服务条款" : "Terms"}</a>
            {zh ? "（截单后不可退款，未取货保留两天）。" : " (no refunds after the batch closes; missed pickups are held for two days)."}
          </p>
        </aside>
      </div>

      {/* 手机端的吸底结账条。表单很长，合计和按钮要一直在拇指够得到的地方 */}
      <div className="checkout-bar" role="region" aria-label={zh ? "结账" : "Checkout"}>
        {error && <p className="checkout-bar-error" role="alert">{error}</p>}
        <div className="checkout-bar-row">
          <div className="checkout-bar-total">
            <strong>
              {discount > 0 && <s className="checkout-bar-was">{formatCents(subtotal, locale)}</s>}
              {formatCents(total, locale)}
            </strong>
            <span>
              {boxes === 0
                ? (zh ? "还没选口味" : "Nothing picked yet")
                : (zh ? `${boxes} 盒` : `${boxes} ${boxes === 1 ? "box" : "boxes"}`)
                  + (slot
                    ? ` · ${isWeChatDay(slot.starts_at) ? fmtDay(slot.starts_at, locale) : fmtTimeRange(slot.starts_at, slot.ends_at, locale)}`
                    : later ? (zh ? " · 之后约时间" : " · time TBD") : "")}
            </span>
          </div>
          <button type="button" className={`checkout-bar-cta ${missing ? "is-waiting" : ""}`}
            onClick={onCta} disabled={busy}>
            {ctaLabel}
          </button>
        </div>
      </div>
    </>
  );
}

/** 「已带上优惠码 XMAS20：全部 8 折，下面已是折后价」 */
function promoText(c: LinkedCoupon, locale: Locale, perBox: boolean): string {
  const zh = locale === "zh";
  const min = c.minSubtotalCents > 0
    ? (zh ? `，满 ${formatCents(c.minSubtotalCents, locale)} 可用` : ` on orders of ${formatCents(c.minSubtotalCents, locale)}+`)
    : "";
  if (c.kind === "percent") {
    const pct = c.percentOff ?? 0;
    const zhe = String((100 - pct) / 10);
    return zh
      ? `已带上优惠码 ${c.code}：全部 ${zhe} 折${min}。${perBox ? "下面已是折后价，" : ""}结账时自动使用。`
      : `Code ${c.code} applied: ${pct}% off${min}. ${perBox ? "Prices below already include it. " : ""}It's used automatically at checkout.`;
  }
  const amt = formatCents(c.amountOffCents ?? 0, locale);
  return zh
    ? `已带上优惠码 ${c.code}：下单立减 ${amt}${min}，结账时自动使用。`
    : `Code ${c.code} applied: ${amt} off${min}. It's used automatically at checkout.`;
}
