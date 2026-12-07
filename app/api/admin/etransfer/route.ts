import { NextResponse } from "next/server";
import { z } from "zod";
import { adminRequest, fail } from "@/lib/admin-api";
import { confirmEtransfer, syncEtransfers, expireOverdueEtransfers } from "@/lib/etransfer-server";
import { releaseOrderHold } from "@/lib/orders";
import { recentTelegramChats, sendTelegram, telegramConfigured } from "@/lib/notify";

/**
 * e-Transfer 对账页的所有操作。
 */
const Body = z.discriminatedUnion("action", [
  // 待处理的到账 → 确认是某张单
  z.object({ action: z.literal("confirm_receipt"), receiptId: z.string().uuid(), orderId: z.string().uuid() }),
  // 待处理的到账 → 忽略（私人转账、重复通知等）
  z.object({ action: z.literal("ignore_receipt"), receiptId: z.string().uuid() }),
  // 没有到账记录也确认收款（比如顾客转到了别的邮箱）
  z.object({ action: z.literal("confirm_order"), orderId: z.string().uuid() }),
  z.object({ action: z.literal("cancel_order"), orderId: z.string().uuid() }),
  z.object({ action: z.literal("set_enabled"), enabled: z.boolean() }),
  z.object({ action: z.literal("sync") }),
  z.object({ action: z.literal("telegram_detect") }),
  z.object({ action: z.literal("telegram_save"), chatId: z.string().trim().regex(/^-?\d+$/) }),
  z.object({ action: z.literal("telegram_test") }),
]);

export async function POST(req: Request) {
  const r = await adminRequest(req, Body);
  if ("error" in r) return r.error;
  const { db, body } = r;

  switch (body.action) {
    case "confirm_receipt": {
      const { data: rec } = await db.from("etransfer_receipts")
        .select("id, reference, sender_name, status").eq("id", body.receiptId).maybeSingle();
      if (!rec) return fail("找不到这笔到账记录", 404);
      if (rec.status === "matched") return fail("这笔已经确认过了", 409);
      const res = await confirmEtransfer({
        orderId: body.orderId,
        receipt: { id: rec.id, reference: rec.reference, sender: rec.sender_name },
        note: "后台手动核对",
      });
      return res.ok ? NextResponse.json({ ok: true, late: res.late }) : fail(res.message ?? "确认失败", 409);
    }
    case "ignore_receipt": {
      await db.from("etransfer_receipts").update({ status: "ignored", resolved_at: new Date().toISOString() })
        .eq("id", body.receiptId).neq("status", "matched");
      return NextResponse.json({ ok: true });
    }
    case "confirm_order": {
      const res = await confirmEtransfer({ orderId: body.orderId, receipt: null, note: "后台手动确认（无到账记录）" });
      return res.ok ? NextResponse.json({ ok: true, late: res.late }) : fail(res.message ?? "确认失败", 409);
    }
    case "cancel_order": {
      const { data: o } = await db.from("orders").select("order_no").eq("id", body.orderId).maybeSingle();
      if (!o) return fail("找不到订单", 404);
      const ok = await releaseOrderHold(o.order_no, "cancelled");
      return ok ? NextResponse.json({ ok: true }) : fail("这张单已经不是待付款状态", 409);
    }
    case "set_enabled": {
      const { error } = await db.from("site_settings").update({ etransfer_enabled: body.enabled }).eq("id", 1);
      return error ? fail(`保存失败（是否已执行迁移 016？）：${error.message}`) : NextResponse.json({ ok: true });
    }
    case "sync": {
      const expired = await expireOverdueEtransfers();
      const res = await syncEtransfers();
      return NextResponse.json({ ok: !res.error, expired, ...res });
    }
    case "telegram_detect": {
      if (!telegramConfigured) return fail("还没有在 Vercel 配置 TELEGRAM_BOT_TOKEN", 400);
      const r = await recentTelegramChats();
      return r.ok ? NextResponse.json(r) : fail(`读取 bot 消息失败：${r.error}`, 400);
    }
    case "telegram_save": {
      const test = await sendTelegram("✅ 不太甜研究所的订单通知已经接到这里了。", body.chatId);
      if (!test.ok) return fail(`发不出去：${test.error}`, 400);
      const { error } = await db.from("site_settings").update({ telegram_chat_id: body.chatId }).eq("id", 1);
      return error ? fail(`保存失败（是否已执行迁移 016？）：${error.message}`) : NextResponse.json({ ok: true });
    }
    case "telegram_test": {
      const res = await sendTelegram("🔔 测试通知：收到这条说明 Telegram 通知正常。");
      return res.ok ? NextResponse.json({ ok: true }) : fail(res.error, 400);
    }
  }
}
