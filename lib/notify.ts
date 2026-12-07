import { serviceClient } from "./supabase";
import { sendAdminNotice } from "./email";
import { formatCents } from "./money";
import { fmtSlot } from "./time";
import { ITEMS_WITH_FLAVOUR, itemLabel, shortOrderNo } from "./order-label";
import { SITE_URL } from "./site";
import type { MixPart } from "./types";

/**
 * 给店主的即时通知。全部走这一个出口：
 *   配了 Telegram（TELEGRAM_BOT_TOKEN + chat id）→ 发 Telegram
 *   没配 → 退回发邮件给后台管理员
 * 通知失败只记日志，绝不能让下单、付款流程跟着失败。
 */

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
export const telegramConfigured = Boolean(TOKEN);

/** chat id：环境变量优先，其次是后台「检测」后存进 site_settings 的 */
export async function telegramChatId(): Promise<string | null> {
  if (process.env.TELEGRAM_CHAT_ID) return process.env.TELEGRAM_CHAT_ID;
  const db = serviceClient();
  if (!db) return null;
  const { data, error } = await db.from("site_settings").select("telegram_chat_id").eq("id", 1).maybeSingle();
  return !error ? ((data?.telegram_chat_id as string | null) ?? null) : null;
}

export const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** 发一条 Telegram。chatId 不传就用已保存的 */
export async function sendTelegram(html: string, chatId?: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!TOKEN) return { ok: false, error: "没有配置 TELEGRAM_BOT_TOKEN" };
  const chat = chatId ?? (await telegramChatId());
  if (!chat) return { ok: false, error: "还没有设置 chat id" };
  try {
    const res = await fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text: html, parse_mode: "HTML", disable_web_page_preview: true }),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => ({}));
    return data.ok ? { ok: true } : { ok: false, error: data.description ?? `HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** 最近给 bot 发过消息的聊天，后台「检测 chat id」用 */
export async function recentTelegramChats(): Promise<{ id: string; title: string }[]> {
  if (!TOKEN) return [];
  const res = await fetch(`https://api.telegram.org/bot${TOKEN}/getUpdates?limit=50`, { cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  const seen = new Map<string, string>();
  for (const u of (data.result ?? []) as Record<string, { chat?: { id: number; title?: string; first_name?: string; last_name?: string; username?: string; type?: string } }>[]) {
    const chat = (u.message ?? u.channel_post ?? u.my_chat_member)?.chat;
    if (!chat) continue;
    const name = chat.title ?? [chat.first_name, chat.last_name].filter(Boolean).join(" ") ?? chat.username ?? "";
    seen.set(String(chat.id), `${name || chat.username || "未命名"}（${chat.type === "private" ? "私聊" : "群组"}）`);
  }
  return [...seen].map(([id, title]) => ({ id, title }));
}

/**
 * 统一出口。html 给 Telegram；邮件退路用 plain 的标题和几行字。
 */
async function notify(html: string, fallback: { subject: string; lines: string[] }): Promise<void> {
  try {
    if (TOKEN) {
      const r = await sendTelegram(html);
      if (r.ok) return;
      console.error("[notify] Telegram 发送失败，改发邮件", r.error);
    }
    await sendAdminNotice(fallback.subject, fallback.lines);
  } catch (e) {
    console.error("[notify] 通知失败", fallback.subject, e);
  }
}

// ---------------------------------------------------------------- 订单内容

const METHOD: Record<string, string> = {
  card: "信用卡", alipay: "支付宝", wechat_pay: "微信支付", etransfer: "e-Transfer",
  stripe: "Stripe（信用卡/支付宝）", mock: "模拟支付", cash: "现金",
};
export const methodLabel = (m: string | null | undefined) => (m ? METHOD[m] ?? m : "未知");

type OrderForNotice = {
  id: string; order_no: string; batch_id: string; contact_name: string; contact_phone: string;
  contact_email: string; total_cents: number; subtotal_cents: number; discount_cents?: number | null;
  gift_message: string | null; payment_method: string | null;
  etransfer_amount_cents?: number | null; expires_at?: string | null;
  order_items?: Array<{
    quantity: number; variant_name_zh: string; variant_name_en: string;
    flavours?: { name_zh: string; name_en: string } | null; mix_split?: MixPart[] | null;
  }>;
  pickup_slots?: { starts_at: string; ends_at: string } | null;
  coupons?: { code: string } | null;
};

async function loadOrder(orderId: string): Promise<OrderForNotice | null> {
  const db = serviceClient();
  if (!db) return null;
  // 券码要连表取；coupons 关系不存在时退回不带券码的查询
  const full = await db.from("orders")
    .select(`*, ${ITEMS_WITH_FLAVOUR}, pickup_slots(*), coupons(code)`).eq("id", orderId).maybeSingle();
  if (!full.error) return full.data as OrderForNotice | null;
  const { data } = await db.from("orders")
    .select(`*, ${ITEMS_WITH_FLAVOUR}, pickup_slots(*)`).eq("id", orderId).maybeSingle();
  return data as OrderForNotice | null;
}

function orderBody(o: OrderForNotice): string[] {
  const lines: string[] = [];
  lines.push(`顾客：${escHtml(o.contact_name)} · ${escHtml(o.contact_phone)}`);
  lines.push("明细：");
  for (const i of o.order_items ?? []) lines.push(`· ${escHtml(itemLabel(i))} × ${i.quantity}`);
  lines.push(o.pickup_slots
    ? `取货：${escHtml(fmtSlot(o.pickup_slots.starts_at, o.pickup_slots.ends_at, "zh"))}`
    : "取货：<b>没选时段，要联系约时间</b>");
  const off = Math.max(0, o.subtotal_cents - o.total_cents);
  if (o.coupons?.code || (o.discount_cents ?? 0) > 0) {
    lines.push(`优惠：${o.coupons?.code ? escHtml(o.coupons.code) + " " : ""}−${formatCents(o.discount_cents || off)}`);
  }
  if (o.gift_message) lines.push(`礼品留言：${escHtml(o.gift_message)}`);
  return lines;
}

const strip = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const link = (path: string, text: string) => `<a href="${SITE_URL}${path}">${text}</a>`;

/** 本期已成交的单数、盒数、金额 */
async function batchTally(batchId: string): Promise<string | null> {
  const db = serviceClient();
  if (!db) return null;
  const { data } = await db.from("orders")
    .select("total_cents, order_items(quantity)").eq("batch_id", batchId)
    .in("status", ["paid", "packed", "picked_up", "no_show"]);
  if (!data) return null;
  const boxes = data.reduce((n, o) => n + ((o.order_items ?? []) as { quantity: number }[]).reduce((m, i) => m + i.quantity, 0), 0);
  const money = data.reduce((n, o) => n + Number(o.total_cents), 0);
  return `本期累计：${data.length} 单 · ${boxes} 盒 · ${formatCents(money)}`;
}

// ---------------------------------------------------------------- 四种通知

/** 顾客点了结账（还没付钱）。method：stripe / etransfer */
export async function notifyNewOrder(orderId: string, method: string): Promise<void> {
  const o = await loadOrder(orderId);
  if (!o) return;
  const amount = o.etransfer_amount_cents ?? o.total_cents;
  const head = `🛒 <b>新订单 #${shortOrderNo(o.order_no)}</b>（待付款）`;
  const pay = `付款方式：${methodLabel(method)} · 应付 <b>${formatCents(amount)}</b>`;
  const body = [head, pay, ...orderBody(o)];
  if (method === "etransfer" && o.expires_at) {
    body.push(`付款截止：${escHtml(new Date(o.expires_at).toLocaleString("zh-CN", { timeZone: "America/Vancouver", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }))}`);
  }
  await notify(body.join("\n"), { subject: `新订单 #${shortOrderNo(o.order_no)}（待付款）`, lines: body.slice(1).map(strip) });
}

/** 付款成功。note：怎么确认的（自动 / 手动 / Stripe） */
export async function notifyPaid(orderId: string, extra?: { note?: string; sender?: string | null; late?: boolean }): Promise<void> {
  const o = await loadOrder(orderId);
  if (!o) return;
  const body = [
    `✅ <b>已付款 #${shortOrderNo(o.order_no)} · ${formatCents(o.total_cents)}</b>`,
    `方式：${methodLabel(o.payment_method)}${extra?.note ? `（${escHtml(extra.note)}）` : ""}`,
  ];
  if (extra?.sender) body.push(`转账人：${escHtml(extra.sender)}`);
  if (extra?.late) body.push("⚠️ 这单已经过了付款期限才收到钱，名额已经释放过，请核对产能");
  body.push(...orderBody(o));
  const tally = await batchTally(o.batch_id);
  if (tally) body.push("", tally);
  await notify(body.join("\n"), { subject: `已付款 #${shortOrderNo(o.order_no)} · ${formatCents(o.total_cents)}`, lines: body.slice(1).map(strip) });
}

/** 需要店主处理：对不上的转账、Gmail 读不到等 */
export async function notifyAttention(title: string, lines: string[], path = "/admin/etransfer"): Promise<void> {
  const body = [`⏸ <b>${escHtml(title)}</b>`, ...lines.map(escHtml), link(path, "打开后台处理")];
  await notify(body.join("\n"), { subject: title, lines });
}

/** e-Transfer 单超时没付款，名额已释放 */
export async function notifyExpired(orders: { order_no: string; contact_name: string; amount: number }[]): Promise<void> {
  if (!orders.length) return;
  const lines = orders.map((o) => `#${shortOrderNo(o.order_no)} · ${escHtml(o.contact_name)} · ${formatCents(o.amount)}`);
  const body = [`⌛ <b>e-Transfer 超时未付款，已释放 ${orders.length} 单</b>`, ...lines, "（之后 3 天内钱到了，系统仍会认领并提醒你）"];
  await notify(body.join("\n"), { subject: `e-Transfer 超时未付款 ${orders.length} 单`, lines: body.slice(1).map(strip) });
}
