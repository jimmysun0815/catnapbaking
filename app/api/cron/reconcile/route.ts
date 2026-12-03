import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron";
import { serviceClient } from "@/lib/supabase";
import { stripe } from "@/lib/stripe";
import { applyCheckoutSession } from "@/lib/stripe-sync";
import { sendAdminNotice } from "@/lib/email";
import { shortOrderNo } from "@/lib/order-label";

/**
 * 未付款订单的定时对账。由 Supabase 的 pg_cron 每分钟调用一次（见迁移 014），
 * 只在有订单「到点该查」时才会被叫醒。
 *
 * 每张订单去 Stripe 查结账会话的真实状态：
 *   已付款   → 补成已付款、发确认邮件；并提醒店主「webhook 没送到」
 *   已过期   → 释放名额
 *   还开着   → 按翻倍间隔安排下一次：1、2、4、8、16、32 分钟
 * 查满 6 次（约一小时）还没有结论、或下单超过一天的，停止自动检查并记日志。
 */
const MAX_CHECKS = 6;
const BATCH = 25;

export async function POST(req: Request) { return run(req); }
export async function GET(req: Request) { return run(req); }

async function run(req: Request) {
  if (!authorizeCron(req)) return new NextResponse("unauthorized", { status: 401 });
  const db = serviceClient();
  const s = stripe();
  if (!db || !s) return NextResponse.json({ ok: true, note: "not configured" });

  const now = Date.now();
  const { data: due, error } = await db.from("orders")
    .select("id, order_no, payment_ref, recheck_count, created_at, total_cents")
    .eq("status", "pending")
    .not("next_recheck_at", "is", null)
    .lte("next_recheck_at", new Date(now).toISOString())
    .order("next_recheck_at")
    .limit(BATCH);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const result = { checked: 0, paid: 0, expired: 0, open: 0, stopped: 0, failed: 0 };
  const recovered: string[] = [];

  for (const o of due ?? []) {
    result.checked++;
    const ref = String(o.payment_ref ?? "");
    try {
      // 不是 Stripe 结账的单（比如模拟支付）没什么可查的
      if (!ref.startsWith("cs_")) {
        await db.from("orders").update({ next_recheck_at: null }).eq("id", o.id);
        result.stopped++;
        continue;
      }

      const session = await s.checkout.sessions.retrieve(ref);
      // eventId 用会话编号派生：同一张单不管查几次，都只会处理一次
      const outcome = await applyCheckoutSession(s, session, `reconcile:${session.id}`);

      if (outcome === "paid") {
        result.paid++;
        recovered.push(`订单 ${shortOrderNo(o.order_no)}（${o.order_no}），$${(Number(o.total_cents) / 100).toFixed(2)}`);
        continue;
      }
      if (outcome === "expired") { result.expired++; continue; }
      if (outcome !== "open") {
        await db.from("orders").update({ next_recheck_at: null }).eq("id", o.id);
        continue;
      }

      // 还在结账：排下一次。第 n 次检查之后等 2^n 分钟
      const count = Number(o.recheck_count ?? 0) + 1;
      const tooOld = now - new Date(o.created_at).getTime() > 24 * 3600_000;
      if (count >= MAX_CHECKS || tooOld) {
        await db.from("orders").update({ recheck_count: count, next_recheck_at: null }).eq("id", o.id);
        console.warn("[reconcile] 查满次数仍未结束，停止自动检查", o.order_no, session.status, session.payment_status);
        result.stopped++;
      } else {
        await db.from("orders").update({
          recheck_count: count,
          next_recheck_at: new Date(now + 2 ** count * 60_000).toISOString(),
        }).eq("id", o.id);
        result.open++;
      }
    } catch (e) {
      // 这一张出错（网络、Stripe 暂时不可用）不影响其他单；一分钟后再试，同样受次数上限约束
      result.failed++;
      console.error("[reconcile] 检查失败", o.order_no, e);
      const count = Number(o.recheck_count ?? 0) + 1;
      await db.from("orders").update({
        recheck_count: count,
        next_recheck_at: count >= MAX_CHECKS ? null : new Date(now + 60_000).toISOString(),
      }).eq("id", o.id);
    }
  }

  // 钱扣了网站却没收到付款通知，说明 webhook 出了问题，提醒店主去看一眼
  if (recovered.length) {
    await sendAdminNotice("有付款是靠定时对账才补上的", [
      "下面这些订单顾客已经付了款，但网站没有收到 Stripe 的付款通知（webhook）。定时对账已经把它们补成「已付款」并发出了确认邮件。",
      ...recovered,
      "如果这种情况反复出现，请到 Stripe 后台 → Webhooks 查看投递记录，确认端点地址带 www、签名密钥和 Vercel 上的 STRIPE_WEBHOOK_SECRET 一致。",
    ]).catch((e) => console.error("[reconcile] 管理员提醒发送失败", e));
  }

  return NextResponse.json({ ok: true, ...result });
}
