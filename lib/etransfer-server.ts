import { serviceClient } from "./supabase";
import { markOrderPaid, releaseOrderHold } from "./orders";
import { notifyAttention } from "./notify";
import { gmailConfigured, fetchInteracMessages, messageText, parseDeposit, isVerifiedInterac, GmailError } from "./gmail";
import {
  etransferDeadline, pickUniqueAmount, matchReceipt, LATE_PAYMENT_DAYS, type MatchCandidate,
} from "./etransfer";
import { formatCents } from "./money";
import { shortOrderNo } from "./order-label";
import type { Locale } from "./types";

/**
 * e-Transfer 的数据库部分。规则（专属金额、对账判断）在 lib/etransfer.ts，这里只管读写。
 * 迁移 016 没执行时，所有函数都安静地退化成「没开 e-Transfer」，不影响 Stripe 下单。
 */

export type EtransferSettings = {
  /** 迁移 016 是否已执行 */
  ready: boolean;
  /** 对顾客开放。关着的时候只有管理员能在下单页看到 */
  enabled: boolean;
  gmailLastSyncAt: string | null;
  gmailLastError: string | null;
  telegramChatId: string | null;
};

export async function getEtransferSettings(): Promise<EtransferSettings> {
  const off: EtransferSettings = { ready: false, enabled: false, gmailLastSyncAt: null, gmailLastError: null, telegramChatId: null };
  const db = serviceClient();
  // 演示模式（没接数据库）：当作已就绪、未开放，演示里的「管理员」能看到，方便本地走流程
  if (!db) return { ...off, ready: true };
  const { data, error } = await db.from("site_settings")
    .select("etransfer_enabled, gmail_last_sync_at, gmail_last_error, telegram_chat_id").eq("id", 1).maybeSingle();
  if (error || !data) return off;
  return {
    ready: true,
    enabled: Boolean(data.etransfer_enabled),
    gmailLastSyncAt: data.gmail_last_sync_at ?? null,
    gmailLastError: data.gmail_last_error ?? null,
    telegramChatId: data.telegram_chat_id ?? null,
  };
}

/** 这位访客在下单页能不能看到 e-Transfer：对外开放了，或者是管理员（测试用） */
export async function etransferVisibleTo(isAdmin: boolean): Promise<{ show: boolean; adminOnly: boolean }> {
  const s = await getEtransferSettings();
  if (!s.ready) return { show: false, adminOnly: false };
  if (s.enabled) return { show: true, adminOnly: false };
  return { show: isAdmin, adminOnly: isAdmin };
}

/** 迟到的钱还能认领的最早下单时间 */
export const lateCutoff = () => new Date(Date.now() - LATE_PAYMENT_DAYS * 86400_000).toISOString();

/** 能收钱的 e-Transfer 单：待付款的，加最近 3 天内过期/取消的（迟到的钱也要能认领） */
export async function etransferCandidates(): Promise<MatchCandidate[]> {
  const db = serviceClient();
  if (!db) return [];
  const { data } = await db.from("orders")
    .select("id, order_no, status, etransfer_amount_cents, etransfer_cents_off, total_cents, created_at")
    .eq("payment_method", "etransfer")
    .or(`status.eq.pending,and(status.in.(expired,cancelled),created_at.gt.${lateCutoff()})`);
  return (data ?? []) as MatchCandidate[];
}

/**
 * 顾客选了 e-Transfer：定专属金额、写截止时间。
 * payable = 用券之后的应付金额（分）。返回顾客要转的金额和截止时间。
 */
export async function setupEtransferOrder(args: {
  orderId: string; payable: number; closesAt: string; locale: Locale;
}): Promise<{ amount: number; off: number; deadline: Date }> {
  const { orderId, payable, closesAt, locale } = args;
  const deadline = etransferDeadline(closesAt);
  const db = serviceClient();
  if (!db) {
    const pick = pickUniqueAmount(payable, []) ?? { amount: payable, off: 0 };
    return { ...pick, deadline };
  }

  // 先数再写，并发时两张同价的单可能挑到同一个金额。写完复核，撞了就换下一个
  const exclude = new Set<number>();
  for (let attempt = 0; attempt < 5; attempt++) {
    const taken = (await etransferCandidates())
      .filter((c) => c.id !== orderId)
      .map((c) => c.etransfer_amount_cents)
      .filter((n): n is number => n != null);
    const pick = pickUniqueAmount(payable, [...taken, ...exclude]) ?? { amount: payable, off: 0 };

    const { error } = await db.from("orders").update({
      payment_method: "etransfer",
      etransfer_amount_cents: pick.amount,
      etransfer_cents_off: pick.off,
      total_cents: pick.amount,
      expires_at: deadline.toISOString(),
      locale,
    }).eq("id", orderId);
    if (error) throw new Error(`e-Transfer 设置失败（是否已执行迁移 016？）：${error.message}`);

    const { data: clash } = await db.from("orders").select("id")
      .eq("payment_method", "etransfer").eq("etransfer_amount_cents", pick.amount)
      .eq("status", "pending").neq("id", orderId).limit(1);
    if (!clash?.length || pick.off === 0) return { ...pick, deadline };
    exclude.add(pick.amount);
  }
  throw new Error("e-Transfer 专属金额分配失败");
}

/**
 * 确认一张 e-Transfer 单已收款。自动对账和后台手动确认都走这里。
 * receipt 不传 = 后台手动确认（比如顾客转到了别的邮箱）
 */
export async function confirmEtransfer(args: {
  orderId: string;
  receipt?: { id: string; reference: string | null; sender: string | null } | null;
  note: string;
}): Promise<{ ok: boolean; late?: boolean; message?: string }> {
  const db = serviceClient();
  if (!db) return { ok: false, message: "数据库未连接" };
  const { data: order } = await db.from("orders")
    .select("id, order_no, status, locale, payment_method").eq("id", args.orderId).maybeSingle();
  if (!order) return { ok: false, message: "找不到订单" };
  if (!["pending", "expired", "cancelled"].includes(order.status)) {
    return { ok: false, message: `订单已经是「${order.status}」状态，不需要再确认` };
  }

  const r = args.receipt;
  const res = await markOrderPaid({
    orderNo: order.order_no,
    method: "etransfer",
    // 同一笔转账（参考号）只能确认一次；手动确认按订单去重
    eventId: r?.reference ? `etransfer:${r.reference}` : `etransfer-manual:${order.id}`,
    paymentRef: r?.reference ?? null,
    locale: (order.locale as Locale) ?? "zh",
    moneyReceived: true,
    notice: { note: args.note, sender: r?.sender ?? null },
  });
  if (res.alreadyDone && !res.orderId) return { ok: false, message: "这笔转账或这张单已经处理过了" };

  if (r) {
    await db.from("etransfer_receipts").update({
      status: "matched", order_id: order.id, match_note: args.note, resolved_at: new Date().toISOString(),
    }).eq("id", r.id);
  }
  return { ok: true, late: res.late };
}

// ---------------------------------------------------------------- 读邮箱、对账

export type SyncResult = { read: number; matched: number; review: number; ignored: number; rejected: number; error?: string };

/** 读 Gmail 里新到的 Interac 通知，逐封对账。定时任务每分钟调一次，后台也可以手动触发 */
export async function syncEtransfers(): Promise<SyncResult> {
  const result: SyncResult = { read: 0, matched: 0, review: 0, ignored: 0, rejected: 0 };
  const db = serviceClient();
  if (!db) return { ...result, error: "数据库未连接" };
  if (!gmailConfigured) return { ...result, error: "还没有配置 Gmail 授权" };

  const settings = await getEtransferSettings();
  try {
    // 已经处理过的邮件不再下载
    const { data: seen } = await db.from("etransfer_receipts")
      .select("gmail_message_id").gte("received_at", new Date(Date.now() - 6 * 86400_000).toISOString());
    const skip = new Set((seen ?? []).map((r) => r.gmail_message_id as string));
    const messages = await fetchInteracMessages(skip);

    for (const msg of messages.reverse()) {   // 旧的先处理
      result.read++;
      const parsed = parseDeposit(messageText(msg));
      const verified = isVerifiedInterac(msg);
      const base = {
        gmail_message_id: msg.id,
        reference: parsed.reference,
        amount_cents: parsed.amountCents,
        sender_name: parsed.sender,
        message: parsed.message,
        sent_on: parsed.sentOn,
        received_at: new Date(Number(msg.internalDate)).toISOString(),
        verified,
      };

      // 不是到账通知（比如 Interac 的其他邮件），或者签名验不过：记下来但不碰订单
      if (!parsed.isDeposit || !parsed.reference || parsed.amountCents == null || !verified) {
        const why = !verified ? "签名验证没通过，可能是伪造的邮件" : !parsed.isDeposit ? "不是到账通知" : "没读到金额或参考号";
        await db.from("etransfer_receipts").upsert({ ...base, status: "rejected", match_note: why }, { onConflict: "gmail_message_id", ignoreDuplicates: true });
        result.rejected++;
        const related = parsed.isDeposit && parsed.amountCents != null
          && matchReceipt({ amount_cents: parsed.amountCents, message: parsed.message }, await etransferCandidates()).kind !== "none";
        if (!verified && related) {
          await notifyAttention("收到一封签名验证不通过的「到账通知」", [
            `金额 ${parsed.amountCents != null ? formatCents(parsed.amountCents) : "?"} · 来自 ${parsed.sender ?? "?"}`,
            "系统没有确认任何订单。请登录网银核实是否真的到账。",
          ]);
        }
        continue;
      }

      const { data: inserted, error: insErr } = await db.from("etransfer_receipts")
        .insert({ ...base, status: "review" }).select("id").maybeSingle();
      if (insErr || !inserted) {
        // 参考号重复：同一笔钱的另一封通知（比如转发），忽略
        if (insErr?.code === "23505") { result.rejected++; continue; }
        throw new Error(insErr?.message ?? "写入到账记录失败");
      }

      const match = matchReceipt({ amount_cents: parsed.amountCents, message: parsed.message }, await etransferCandidates());
      if (match.kind === "auto") {
        const r = await confirmEtransfer({
          orderId: match.order.id,
          receipt: { id: inserted.id, reference: parsed.reference, sender: parsed.sender },
          note: `自动确认：${match.note}`,
        });
        if (r.ok) { result.matched++; continue; }
        await db.from("etransfer_receipts").update({ suggested_order_id: match.order.id, match_note: r.message ?? "自动确认失败" }).eq("id", inserted.id);
      } else if (match.kind === "none") {
        // 和订单无关的汇款：记下来（以后不再重复读），不进待处理，不提醒
        await db.from("etransfer_receipts").update({ status: "ignored", match_note: match.note }).eq("id", inserted.id);
        result.ignored++;
        continue;
      } else {
        await db.from("etransfer_receipts").update({
          suggested_order_id: match.suggested?.id ?? null, match_note: match.note,
        }).eq("id", inserted.id);
      }
      result.review++;
      await notifyAttention("有一笔 e-Transfer 需要你核对", [
        `${formatCents(parsed.amountCents)} · ${parsed.sender ?? "?"}`,
        `备注：${parsed.message ?? "（没写）"}`,
        match.kind === "review" ? match.note : "",
        match.kind === "review" && match.suggested ? `可能是订单 #${shortOrderNo(match.suggested.order_no)}，在后台点一下确认即可` : "",
      ].filter(Boolean));
    }

    await db.from("site_settings").update({ gmail_last_sync_at: new Date().toISOString(), gmail_last_error: null }).eq("id", 1);
    return result;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[etransfer] 同步失败", msg);
    // 同样的错误只提醒一次，不要每分钟刷屏
    if (settings.gmailLastError !== msg) {
      await notifyAttention("读取收款邮箱失败", [msg, e instanceof GmailError ? "可能需要重新做 Gmail 授权。" : ""].filter(Boolean));
    }
    await db.from("site_settings").update({ gmail_last_error: msg }).eq("id", 1);
    return { ...result, error: msg };
  }
}

/** 超过付款期限的 e-Transfer 单：释放名额、退券，并通知店主 */
export async function expireOverdueEtransfers(): Promise<number> {
  const db = serviceClient();
  if (!db) return 0;
  const { data } = await db.from("orders")
    .select("order_no, contact_name, etransfer_amount_cents, total_cents")
    .eq("payment_method", "etransfer").eq("status", "pending")
    .lt("expires_at", new Date().toISOString());
  const released: { order_no: string; contact_name: string; amount: number }[] = [];
  for (const o of data ?? []) {
    if (await releaseOrderHold(o.order_no, "expired")) {
      released.push({ order_no: o.order_no, contact_name: o.contact_name, amount: o.etransfer_amount_cents ?? o.total_cents });
    }
  }
  return released.length;
}
