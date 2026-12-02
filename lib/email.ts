import { serviceClient } from "./supabase";
import { formatCents } from "./money";
import { SITE_URL } from "./site";
import { getSender } from "./sender";
import { fmtDay, fmtSlot } from "./time";
import type { Locale } from "./types";
import { ITEMS_WITH_FLAVOUR, itemLabel, shortOrderNo } from "./order-label";

/**
 * 邮件走 Resend。
 * 注意：Supabase 自带的验证码邮件每小时只有几封额度，
 * 上线前必须在 Supabase 后台把 SMTP 换成 Resend，否则开单当天顾客登录不了。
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

/**
 * 后台「发一封测试邮件」。和收据走同一个发送函数，
 * 失败时把 Resend 的原话返回，比如域名没验证、密钥不对。
 */
export async function sendTestEmail(to: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!RESEND_KEY) return { ok: false, error: "RESEND_API_KEY 没有配置（或值为空），邮件只会打印到日志，不会真的发出。" };
  try {
    const { from } = await getSender();
    await send(to, "测试邮件 · 不太甜研究所", shell(`
      <h1 style="font-size:20px;margin:4px 0 16px">邮件发送正常</h1>
      <p style="font-size:14px">这是一封从网站后台发出的测试邮件。收到它，说明订单确认和取货提醒也能正常发出。</p>
      <p style="font-size:12px;color:#726F68">发件人：${esc(from)}</p>`));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

async function send(to: string, subject: string, html: string) {
  if (!RESEND_KEY) {
    console.log(`[email:demo] → ${to} | ${subject}`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${RESEND_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: (await getSender()).from, to, subject, html }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}：${(await res.text()).slice(0, 300)}`);
}

/** 顾客填的内容要转义后才能拼进 HTML，否则名字里带个 < 就能把邮件排版搞坏 */
function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

type OrderRow = {
  id: string; order_no: string; contact_name: string; contact_email: string;
  subtotal_cents: number; total_cents: number;
  order_items?: Array<{
    quantity: number; unit_price_cents: number; variant_name_zh: string; variant_name_en: string;
    flavours?: { name_zh: string; name_en: string } | null;
  }>;
  batches?: { pickup_address?: string | null; pickup_note_zh?: string | null; pickup_note_en?: string | null } | null;
  pickup_slots?: { starts_at: string; ends_at: string } | null;
};

function shell(inner: string): string {
  return `
  <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;color:#2A2A26">
    <table role="presentation" style="border-collapse:collapse;margin-bottom:18px">
      <tr>
        <td style="padding-right:10px">
          <img src="${SITE_URL}/brand/cat-nap-mark-128.png" width="42" height="42" alt=""
               style="display:block;border-radius:50%;background:#e9bb67" />
        </td>
        <td style="font-family:Georgia,serif;font-size:15px;color:#33241e;letter-spacing:.06em">
          不太甜研究所<br>
          <span style="font-size:9px;letter-spacing:.14em;color:#8a6853">CAT NAP BAKING</span>
        </td>
      </tr>
    </table>
    ${inner}
    <p style="font-size:12px;color:#726F68;border-top:1px solid #D9D5CA;padding-top:12px;margin-top:20px">
      Cat Nap Baking Ltd. · Richmond, British Columbia
    </p>
  </div>`;
}

function pickupBlock(order: OrderRow, locale: Locale): string {
  const zh = locale === "zh";
  const slot = order.pickup_slots;
  // 时间一律按店铺时区排。服务器在 UTC，直接 toLocaleString 会差 7–8 小时
  const when = slot ? fmtSlot(slot.starts_at, slot.ends_at, locale) : (zh ? "另行通知" : "To be confirmed");
  const note = zh ? order.batches?.pickup_note_zh : order.batches?.pickup_note_en;
  return `
    <p style="font-size:14px"><strong>${zh ? "取货时间" : "Pickup time"}</strong><br>${esc(when)}</p>
    <p style="font-size:14px"><strong>${zh ? "取货地点" : "Pickup location"}</strong><br>${esc(order.batches?.pickup_address ?? "")}</p>
    ${note ? `<p style="font-size:13px;color:#5d5a52">${esc(note)}</p>` : ""}`;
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

async function loadOrder(orderId: string): Promise<OrderRow | null> {
  const db = serviceClient();
  if (!db) return null;
  const { data } = await db
    .from("orders").select(`*, ${ITEMS_WITH_FLAVOUR}, batches(*), pickup_slots(*)`)
    .eq("id", orderId).single();
  return (data as OrderRow) ?? null;
}

/** 品牌收据邮件。Stripe 自带收据要在后台关掉，避免顾客收到两封 */
export async function sendReceipt(orderId: string, locale: Locale = "zh") {
  const order = await loadOrder(orderId);
  if (!order?.contact_email) return;

  const zh = locale === "zh";
  const rows = (order.order_items ?? []).map((i) =>
    `<tr>
       <td style="padding:6px 0">${esc(itemLabel(i, locale))} × ${i.quantity}</td>
       <td style="padding:6px 0;text-align:right">${formatCents(i.unit_price_cents * i.quantity, locale)}</td>
     </tr>`
  ).join("");

  // 用了券要把折扣单列出来，否则明细加起来和合计对不上
  const off = Math.max(0, order.subtotal_cents - order.total_cents);
  const discountRow = off > 0
    ? `<tr><td style="padding:6px 0;color:#b65f3e">${zh ? "优惠" : "Discount"}</td>
           <td style="padding:6px 0;text-align:right;color:#b65f3e">−${formatCents(off, locale)}</td></tr>`
    : "";

  const html = shell(`
    <h1 style="font-size:20px;margin:4px 0 16px">${zh ? "感谢下单，" : "Thank you, "}${esc(order.contact_name)}</h1>
    <p style="font-size:14px">${zh ? "订单号" : "Order"} <strong style="font-size:18px">${esc(shortOrderNo(order.order_no))}</strong>${zh ? "（取货时报这个号）" : " (give this number at pickup)"}</p>
    <table style="width:100%;border-top:1px solid #D9D5CA;border-bottom:1px solid #D9D5CA;font-size:14px;margin:12px 0">
      ${rows}
      ${discountRow}
      <tr><td style="padding:8px 0"><strong>${zh ? "合计" : "Total"}</strong></td>
          <td style="padding:8px 0;text-align:right"><strong>${formatCents(order.total_cents, locale)}</strong></td></tr>
    </table>
    ${pickupBlock(order, locale)}
    <p style="font-size:13px"><a href="${SITE_URL}/${locale}/account" style="color:#b65f3e">${zh ? "查看我的订单" : "View my orders"}</a></p>
    <p style="font-size:12px;color:#726F68">${zh ? "6 个及以上整售，GST 零税率。" : "Boxes of 6 or more are GST zero-rated."}</p>`);

  await send(
    order.contact_email,
    subject("订单确认", "Order confirmed", order, locale),
    html
  );
}

/** 取货前一天的提醒 */
export async function sendPickupReminder(orderId: string, locale: Locale = "zh") {
  const order = await loadOrder(orderId);
  if (!order?.contact_email) return;
  const zh = locale === "zh";

  const html = shell(`
    <h1 style="font-size:20px;margin:4px 0 16px">${zh ? "明天来取曲奇" : "Your cookies are ready tomorrow"}</h1>
    <p style="font-size:14px">${zh ? "订单号" : "Order"} <strong style="font-size:18px">${esc(shortOrderNo(order.order_no))}</strong>${zh ? "，取货时报这个号即可。" : " — give this number at pickup."}</p>
    ${pickupBlock(order, locale)}`);

  await send(
    order.contact_email,
    subject("明天取货提醒", "Pickup tomorrow", order, locale),
    html
  );
}
