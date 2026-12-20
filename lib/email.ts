import { serviceClient } from "./supabase";
import { formatCents } from "./money";
import { SITE_URL } from "./site";
import { getSender } from "./sender";
import { getWeChatContact, type WeChatContact } from "./contact";
import { fmtDay, fmtSlot } from "./time";
import type { Locale } from "./types";
import { ITEMS_WITH_FLAVOUR, itemLabel, shortOrderNo } from "./order-label";
import { C, SANS, SERIF, button, emailLayout, esc, eyebrow, field, heading, panel, para } from "./email-layout";
import { PICKUP_DETAIL, WEEKEND_PICKUP_DETAIL, fmtPickup, isWeChatDay, pickupEarliest, pickupPlace, type PickupPlace } from "./pickup";

/** 邮件标题下的摘要用：周五写日期加钟点，周末只写日期 */
function shortWhen(slot: { starts_at: string; ends_at: string } | null | undefined, locale: Locale): string {
  if (!slot) return "";
  return isWeChatDay(slot.starts_at) ? fmtDay(slot.starts_at, locale) : fmtSlot(slot.starts_at, slot.ends_at, locale);
}
import { CONTACT_EMAIL } from "./contact-email";
import { ETRANSFER_EMAIL, ETRANSFER_PAYEE, etransferMemo } from "./etransfer";

/**
 * 邮件走 Resend。登录验证码不走这里，走 Supabase 的 SMTP（也已配成 Resend），
 * 模板在 supabase/templates/。
 */
const RESEND_KEY = process.env.RESEND_API_KEY;

/** 当前的发信配置。给后台和健康检查看，不含密钥 */
export async function emailConfig() {
  const sender = await getSender();
  return {
    configured: Boolean(RESEND_KEY),
    sender,
    fromDomain: sender.address.split("@")[1] ?? null,
  };
}

async function send(to: string, subject: string, html: string) {
  if (!RESEND_KEY) {
    console.log(`[email:demo] → ${to} | ${subject}`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${RESEND_KEY}`, "content-type": "application/json" },
    // 发件地址没有真邮箱，顾客点「回复」要寄到能收信的联系邮箱
    body: JSON.stringify({ from: (await getSender()).from, reply_to: CONTACT_EMAIL, to, subject, html }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}：${(await res.text()).slice(0, 300)}`);
}

export type OrderRow = {
  id: string; order_no: string; contact_name: string; contact_email: string;
  subtotal_cents: number; total_cents: number; gift_message?: string | null;
  /** e-Transfer 专属金额减掉的零头（迁移 016），和优惠券分开列 */
  etransfer_cents_off?: number | null;
  order_items?: Array<{
    quantity: number; unit_price_cents: number; variant_name_zh: string; variant_name_en: string;
    flavours?: { name_zh: string; name_en: string } | null;
  }>;
  batches?: {
    pickup_address?: string | null; pickup_note_zh?: string | null; pickup_note_en?: string | null;
    /** 这一批所有时段的开始时间，用来写「不早于几点」 */
    pickup_slots?: Array<{ starts_at: string }> | null;
  } | null;
  pickup_slots?: { starts_at: string; ends_at: string } | null;
};

export type BuiltEmail = { subject: string; html: string };

// ---------------------------------------------------------------- 组件

/** 订单号：陶土红底色、白字、居中，取货时报这个 */
function orderNumber(order: OrderRow, locale: Locale): string {
  const zh = locale === "zh";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.clay};margin:20px 0 6px"><tr>
    <td align="center" style="padding:20px 12px 18px">
      <div style="font-family:${SANS};font-size:11px;letter-spacing:.22em;text-transform:uppercase;color:#f8e3d6">${zh ? "订单号 · Order no." : "Order no."}</div>
      <div style="font-family:${SERIF};font-size:56px;line-height:1.1;font-weight:700;letter-spacing:.08em;padding-left:.08em;color:#ffffff;margin:4px 0 6px">${esc(shortOrderNo(order.order_no))}</div>
      <div style="font-family:${SANS};font-size:13px;color:#f8e3d6">${zh ? "取货时报这个号就行" : "Just give this number at pickup"}</div>
    </td>
  </tr></table>`;
}

function itemsTable(order: OrderRow, locale: Locale): string {
  const zh = locale === "zh";
  const td = `font-family:${SANS};font-size:15px;color:${C.cocoa};padding:11px 0;border-bottom:1px solid ${C.line}`;
  const rows = (order.order_items ?? []).map((i) => `<tr>
      <td style="${td}">${esc(itemLabel(i, locale))} <span style="color:${C.muted}">× ${i.quantity}</span></td>
      <td style="${td};text-align:right;white-space:nowrap">${formatCents(i.unit_price_cents * i.quantity, locale)}</td>
    </tr>`).join("");

  // 用了券要把折扣单列出来，否则明细加起来和合计对不上
  const off = Math.max(0, order.subtotal_cents - order.total_cents);
  const cents = Math.min(off, Math.max(0, Number(order.etransfer_cents_off ?? 0)));
  const coupon = off - cents;
  const row = (label: string, v: number) => `<tr>
      <td style="${td};color:${C.clay}">${label}</td>
      <td style="${td};color:${C.clay};text-align:right">−${formatCents(v, locale)}</td>
    </tr>`;
  const discount = (coupon > 0 ? row(zh ? "优惠" : "Discount", coupon) : "")
    + (cents > 0 ? row(zh ? "e-Transfer 零头" : "e-Transfer cents", cents) : "");

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${C.cocoa};margin:22px 0 0">
    ${rows}${discount}
    <tr>
      <td style="font-family:${SANS};font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:${C.muted};padding:16px 0 0">${zh ? "合计" : "Total"}</td>
      <td style="font-family:${SERIF};font-size:26px;color:${C.cocoa};text-align:right;padding:12px 0 0;white-space:nowrap">${formatCents(order.total_cents, locale)}</td>
    </tr>
  </table>`;
}

function pickupPanel(order: OrderRow, locale: Locale): string {
  const zh = locale === "zh";
  // 周五写时段钟点；周末只写日期、具体几点微信约；没选日子的单写「之后联系」。
  // 时间按店铺时区排，服务器在 UTC，直接 toLocaleString 会差 7–8 小时
  const byWeChat = !order.pickup_slots || isWeChatDay(order.pickup_slots.starts_at);
  const when = fmtPickup(order.pickup_slots, locale)
    + (byWeChat ? (() => {
      const earliest = pickupEarliest((order.batches?.pickup_slots ?? []).map((s) => s.starts_at), locale);
      return zh ? `（${earliest}）` : ` (${earliest})`;
    })() : "");
  const note = zh ? order.batches?.pickup_note_zh : order.batches?.pickup_note_en;
  // 邮件里写具体地址（网站上只写大概区域）。周五在厨房，周末在 Richmond Centre；
  // 还没约日子的单两处都列出来，标明哪天去哪
  const places: Array<{ label?: string; place: PickupPlace }> = order.pickup_slots
    ? [{ place: pickupPlace(order.pickup_slots.starts_at) }]
    : [
      { label: zh ? "周五取货" : "Friday pickup", place: PICKUP_DETAIL },
      { label: zh ? "周六、周日取货" : "Saturday & Sunday pickup", place: WEEKEND_PICKUP_DETAIL },
    ];
  const location = places.map(({ label, place }, i) => {
    const address = (label ? `<div style="font-family:${SANS};font-size:13px;font-weight:700;color:${C.clay};margin:${i ? "18px" : "0"} 0 4px">${esc(label)}</div>` : "")
      + (place.spot ? `<div style="font-weight:700;margin-bottom:4px">${esc(zh ? place.spot.zh : place.spot.en)}</div>` : "")
      + `${esc(place.address)}
    <div style="margin-top:6px"><a href="${place.mapsUrl}" style="font-family:${SANS};font-size:13px;color:${C.clay}">${zh ? "在地图中打开 ↗" : "Open in Maps ↗"}</a></div>`
      + pickupPhotos(place, locale);
    return address;
  }).join("");
  return panel(
    field(zh ? "取货时间" : "Pickup time", esc(when)) +
    field(zh ? "取货地点" : "Pickup location", location, true) +
    (note ? `<div style="font-family:${SANS};font-size:13px;line-height:1.75;color:${C.soft};margin-top:16px;padding-top:12px;border-top:1px solid ${C.line}">${esc(note)}</div>` : "")
  );
}

/**
 * 地址下面并排两张一样大的图：地图示意、门口实景。
 * 原图都裁成 800×700，单元格各占一半宽，所以显示出来一样大。
 */
function pickupPhotos(place: PickupPlace, locale: Locale): string {
  const zh = locale === "zh";
  const cells = place.photos.map((p, i) => `
    <td width="50%" valign="top" style="padding:${i === 0 ? "0 6px 0 0" : "0 0 0 6px"}">
      <a href="${SITE_URL}${p.src}" style="text-decoration:none">
        <img src="${SITE_URL}${p.src}" width="240" alt="${esc(zh ? p.zh : p.en)}"
             style="display:block;width:100%;max-width:240px;height:auto;border:1px solid ${C.line};background:#fff" />
      </a>
      <div style="font-family:${SANS};font-size:11.5px;line-height:1.6;color:${C.soft};margin-top:6px">${esc(zh ? p.zh : p.en)}</div>
    </td>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0 0"><tr>${cells}</tr></table>`;
}

/** 添加微信。后台没填微信号和二维码时整块不出现。微信号在上，二维码在下 */
function wechatBlock(w: WeChatContact, locale: Locale): string {
  if (!w.wechatId && !w.wechatQrUrl) return "";
  const zh = locale === "zh";
  return `<div style="border-top:1px solid ${C.line};margin:26px 0 0;padding:20px 0 0">
    <div style="font-family:${SERIF};font-size:17px;color:${C.cocoa};margin:0 0 6px">${zh ? "添加不太甜研究所的微信" : "Add Cat Nap Baking on WeChat"}</div>
    <div style="font-family:${SANS};font-size:13px;line-height:1.75;color:${C.soft}">
      ${zh ? "如需调整取货时间或咨询订单，可通过微信与我们联系。" : "For pickup changes or questions about your order, reach us on WeChat."}
    </div>
    ${w.wechatId ? `<div style="font-family:${SANS};font-size:14px;color:${C.soft};margin:12px 0 0">
      ${zh ? "微信号" : "WeChat ID"}&nbsp;&nbsp;<b style="font-size:16px;letter-spacing:.04em;color:${C.cocoa}">${esc(w.wechatId)}</b>
    </div>` : ""}
    ${w.wechatQrUrl ? `<img src="${esc(w.wechatQrUrl)}" width="200" alt="${zh ? "微信二维码" : "WeChat QR"}"
      style="display:block;margin:14px 0 0;width:200px;max-width:100%;height:auto;background:#fff;border:1px solid ${C.line};padding:5px" />` : ""}
  </div>`;
}

/**
 * 邮件标题带上取货日期：三位数每周都从 001 开始，只写「订单 001」的话，
 * 同一位顾客不同周的邮件会被邮箱归到同一个对话里
 */
function subject(zhTitle: string, enTitle: string, order: OrderRow, locale: Locale): string {
  const no = shortOrderNo(order.order_no);
  const day = order.pickup_slots ? fmtDay(order.pickup_slots.starts_at, locale) : null;
  return locale === "zh"
    ? `${zhTitle} · ${day ? `${day}取货 · ` : ""}订单 ${no} · 不太甜研究所`
    : `${enTitle} · ${day ? `Pickup ${day} · ` : ""}Order ${no} · Cat Nap Baking`;
}

// ---------------------------------------------------------------- 三种邮件（纯函数，后台可以拿来预览）

export function receiptEmail(order: OrderRow, locale: Locale, wechat: WeChatContact): BuiltEmail {
  const zh = locale === "zh";
  const when = shortWhen(order.pickup_slots, locale);
  const byWeChat = !order.pickup_slots || isWeChatDay(order.pickup_slots.starts_at);
  const body =
    eyebrow(zh ? "订单确认 · Order confirmed" : "Order confirmed") +
    heading(zh ? "谢谢，我们开始准备了" : "Thank you — we're on it") +
    para(byWeChat
      ? (zh
        ? "付款已经收到。曲奇会新鲜烤好，具体几点来取我们会通过微信和你约。"
        : "Payment received. Your cookies are baked fresh — we'll arrange the exact pickup time with you on WeChat.")
      : (zh
        ? "付款已经收到。曲奇会在取货当天新鲜烤好，按下面的时间来取就行。"
        : "Payment received. Your cookies are baked fresh for pickup day — see you at the time below."), { muted: true }) +
    orderNumber(order, locale) +
    itemsTable(order, locale) +
    (order.gift_message ? `<div style="height:14px"></div>` + para(`${zh ? "礼品留言" : "Gift message"}：${esc(order.gift_message)}`, { muted: true, size: 13 }) : "") +
    pickupPanel(order, locale) +
    (order.pickup_slots
      ? para(zh ? "取货前一天我们会再发一封提醒。" : "We'll send a reminder the day before.", { muted: true, size: 13 })
      : para(zh ? "你选了之后再约取货时间，我们会通过微信联系你。" : "You chose to arrange pickup later — we'll reach out on WeChat.", { muted: true, size: 13 })) +
    button(`${SITE_URL}/${locale}/account`, zh ? "查看我的订单" : "View my orders") +
    wechatBlock(wechat, locale) +
    `<div style="height:18px"></div>` +
    para(zh ? "6 个及以上整售，GST 零税率。" : "Boxes of 6 or more are GST zero-rated.", { muted: true, size: 11.5 });

  return {
    subject: subject("订单确认", "Order confirmed", order, locale),
    html: emailLayout({
      lang: locale,
      preheader: zh
        ? `订单 ${shortOrderNo(order.order_no)}${when ? ` · ${when} 取货` : ""}`
        : `Order ${shortOrderNo(order.order_no)}${when ? ` · pickup ${when}` : ""}`,
      body,
    }),
  };
}

export function reminderEmail(order: OrderRow, locale: Locale, wechat: WeChatContact): BuiltEmail {
  const zh = locale === "zh";
  const when = shortWhen(order.pickup_slots, locale);
  const byWeChat = !order.pickup_slots || isWeChatDay(order.pickup_slots.starts_at);
  const body =
    eyebrow(zh ? "取货提醒 · Pickup tomorrow" : "Pickup tomorrow") +
    heading(zh ? "明天来取曲奇" : "Your cookies are ready tomorrow") +
    para(byWeChat
      ? (zh ? "明天就可以来取了，按微信里约好的时间来就好。" : "They're ready tomorrow. Come by at the time we arranged on WeChat.")
      : (zh ? "曲奇明天新鲜出炉，按你选的时间来就好。" : "They come out of the oven tomorrow. Come by at the time you picked."), { muted: true }) +
    orderNumber(order, locale) +
    pickupPanel(order, locale) +
    para(zh ? "如需调整取货时间，请提前通过微信与我们联系。" : "If you need to change your pickup time, please contact us on WeChat in advance.", { muted: true, size: 13 }) +
    wechatBlock(wechat, locale);

  return {
    subject: subject("明天取货提醒", "Pickup tomorrow", order, locale),
    html: emailLayout({
      lang: locale,
      preheader: zh ? `订单 ${shortOrderNo(order.order_no)} · ${when}` : `Order ${shortOrderNo(order.order_no)} · ${when}`,
      body,
    }),
  };
}

/** e-Transfer 付款说明：转多少、转到哪、备注写什么、什么时候之前 */
export function etransferEmail(
  order: OrderRow & { etransfer_amount_cents?: number | null; expires_at?: string | null },
  locale: Locale,
): BuiltEmail {
  const zh = locale === "zh";
  const amount = formatCents(order.etransfer_amount_cents ?? order.total_cents, locale);
  const memo = etransferMemo(order.order_no);
  const deadline = order.expires_at
    ? new Date(order.expires_at).toLocaleString(zh ? "zh-CN" : "en-CA", {
        timeZone: "America/Vancouver", month: zh ? "numeric" : "short", day: "numeric",
        weekday: "short", hour: "numeric", minute: "2-digit",
      })
    : null;
  const big = (v: string) => `<span style="font-family:${SERIF};font-size:22px;color:${C.cocoa};font-weight:700">${esc(v)}</span>`;
  const body =
    eyebrow(zh ? "等待付款 · Awaiting e-Transfer" : "Awaiting e-Transfer") +
    heading(zh ? "订单已保留，请完成转账" : "Your order is held — please send the e-Transfer") +
    para(zh
      ? "用网银发一笔 Interac e-Transfer，金额和备注都按下面的写，几分钟内会自动确认，然后你会收到订单确认邮件。"
      : "Send an Interac e-Transfer from your online banking. Use the exact amount and message below and it will be confirmed automatically within a few minutes — you'll get an order confirmation email.", { muted: true }) +
    panel(
      field(zh ? "转账金额（请转这个精确金额）" : "Amount (please send this exact amount)", big(amount)) +
      field(zh ? "收款邮箱" : "Send to", big(ETRANSFER_EMAIL)) +
      field(zh ? "备注 / Message（订单号后三位）" : "Message (last three digits of your order)", big(memo)) +
      field(zh ? "收款人" : "Recipient", esc(ETRANSFER_PAYEE), !deadline) +
      (deadline ? field(zh ? "请在这之前转账" : "Please send by", esc(deadline), true) : "")
    ) +
    para(zh
      ? `金额带了几分钱的零头，是为了自动认出你的订单，比原价少几分，不会多收。超过时间没收到转账，名额会释放给其他人。`
      : `The odd cents help us match your payment automatically — it's a few cents less than the list price, never more. If we haven't received it by the time above, the spot is released.`, { muted: true, size: 13 }) +
    orderNumber(order, locale) +
    itemsTable(order, locale) +
    button(`${SITE_URL}/${locale}/etransfer/${order.order_no}`, zh ? "查看付款状态" : "Check payment status");

  return {
    subject: subject("请完成 e-Transfer 付款", "Please send your e-Transfer", order, locale),
    html: emailLayout({
      lang: locale,
      preheader: zh ? `请转 ${amount} 到 ${ETRANSFER_EMAIL}，备注 ${memo}` : `Send ${amount} to ${ETRANSFER_EMAIL}, message ${memo}`,
      body,
    }),
  };
}

export function testEmail(from: string): BuiltEmail {
  return {
    subject: "测试邮件 · 不太甜研究所",
    html: emailLayout({
      lang: "zh",
      preheader: "邮件发送正常",
      body:
        eyebrow("测试邮件 · Test") +
        heading("邮件发送正常") +
        para("这是一封从网站后台发出的测试邮件。收到它，说明订单确认和取货提醒也能正常发出。", { muted: true }) +
        panel(field("发件人", esc(from), true)),
    }),
  };
}

// ---------------------------------------------------------------- 发送

async function loadOrder(orderId: string): Promise<OrderRow | null> {
  const db = serviceClient();
  if (!db) return null;
  const { data } = await db
    .from("orders").select(`*, ${ITEMS_WITH_FLAVOUR}, batches(*, pickup_slots(starts_at)), pickup_slots(*)`)
    .eq("id", orderId).single();
  return (data as OrderRow) ?? null;
}

/** 品牌收据邮件。Stripe 自带收据要在后台关掉，避免顾客收到两封 */
export async function sendReceipt(orderId: string, locale: Locale = "zh") {
  const order = await loadOrder(orderId);
  if (!order?.contact_email) return;
  const mail = receiptEmail(order, locale, await getWeChatContact());
  await send(order.contact_email, mail.subject, mail.html);
}

/** 取货前一天的提醒 */
export async function sendPickupReminder(orderId: string, locale: Locale = "zh") {
  const order = await loadOrder(orderId);
  if (!order?.contact_email) return;
  const mail = reminderEmail(order, locale, await getWeChatContact());
  await send(order.contact_email, mail.subject, mail.html);
}

/**
 * 后台「发一封测试邮件」。和收据走同一个发送函数，
 * 失败时把 Resend 的原话返回，比如域名没验证、密钥不对。
 */
export async function sendTestEmail(to: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!RESEND_KEY) return { ok: false, error: "RESEND_API_KEY 没有配置（或值为空），邮件只会打印到日志，不会真的发出。" };
  try {
    const { from } = await getSender();
    const mail = testEmail(from);
    await send(to, mail.subject, mail.html);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function sendEtransferInstructions(orderId: string, locale: Locale = "zh") {
  const order = await loadOrder(orderId);
  if (!order?.contact_email) return;
  const mail = etransferEmail(order, locale);
  await send(order.contact_email, mail.subject, mail.html);
}

/**
 * 给店主的提醒。收件人是后台的所有管理员（profiles.is_admin）。
 * 定时对账发现「钱扣了、网站却没收到付款通知」时用：说明 webhook 出了问题，要去看一眼。
 */
export async function sendAdminNotice(subject: string, lines: string[]) {
  const db = serviceClient();
  if (!db) return;
  const { data } = await db.from("profiles").select("email").eq("is_admin", true);
  const to = (data ?? []).map((r) => r.email as string).filter(Boolean);
  if (to.length === 0) { console.warn("[admin-notice] 没有管理员邮箱", subject); return; }
  const html = emailLayout({
    lang: "zh",
    preheader: subject,
    body:
      eyebrow("后台提醒 · Admin") +
      heading(esc(subject)) +
      lines.map((l) => para(esc(l), { muted: true, size: 14 })).join("") +
      button(`${SITE_URL}/admin/orders`, "打开后台订单"),
  });
  for (const addr of to) {
    await send(addr, `${subject} · 不太甜研究所后台`, html).catch((e) => console.error("[admin-notice] failed", addr, e));
  }
}

/** 后台预览用的示例订单，字段和真实订单一致 */
export function sampleOrder(): OrderRow {
  const day = new Date(Date.now() + 2 * 86400_000);
  day.setUTCHours(1, 0, 0, 0);   // 温哥华前一天 18:00
  return {
    id: "preview", order_no: "CN-261211-007", contact_name: "林小姐", contact_email: "preview@example.com",
    subtotal_cents: 7200, total_cents: 6480, gift_message: "生日快乐！",
    order_items: [
      { quantity: 1, unit_price_cents: 2600, variant_name_zh: "6 个装", variant_name_en: "Box of 6",
        flavours: { name_zh: "经典巧克力曲奇", name_en: "Classic Chocolate Chip" } },
      { quantity: 1, unit_price_cents: 4600, variant_name_zh: "12 个礼盒", variant_name_en: "Gift Box of 12",
        flavours: { name_zh: "桂花乌龙", name_en: "Osmanthus Oolong" } },
    ],
    batches: {
      pickup_address: "Richmond, BC（下单后邮件告知具体地址）",
      pickup_note_zh: "取货时请报订单号。请在五天之内享用。",
      pickup_note_en: "Give your order number at pickup. Best enjoyed within 5 days.",
    },
    pickup_slots: { starts_at: day.toISOString(), ends_at: new Date(day.getTime() + 3600_000).toISOString() },
  };
}
