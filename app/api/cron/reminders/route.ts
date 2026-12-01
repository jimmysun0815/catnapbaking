import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron";
import { serviceClient } from "@/lib/supabase";
import { sendPickupReminder } from "@/lib/email";
import { shopDateKey } from "@/lib/time";

/**
 * 取货前一天提醒。Hobby 上触发时间有 ±59 分钟浮动，对提醒邮件可以接受。
 *
 * 「明天」按店铺时区算。服务器在 UTC，用服务器的日历日会在温哥华的
 * 下午四五点之后把「明天」算成后天。
 */
export async function GET(req: Request) {
  if (!authorizeCron(req)) return new NextResponse("unauthorized", { status: 401 });
  const db = serviceClient();
  if (!db) return NextResponse.json({ sent: 0, note: "demo mode" });

  const now = Date.now();
  const tomorrow = shopDateKey(new Date(now + 24 * 3600_000));

  // 先粗筛未来 48 小时，再按店铺时区的日历日精确匹配
  const { data: slots } = await db.from("pickup_slots").select("id, starts_at")
    .gte("starts_at", new Date(now).toISOString())
    .lte("starts_at", new Date(now + 48 * 3600_000).toISOString());
  const slotIds = (slots ?? []).filter((s) => shopDateKey(s.starts_at) === tomorrow).map((s) => s.id);
  if (slotIds.length === 0) return NextResponse.json({ sent: 0 });

  const { data: orders } = await db.from("orders")
    .select("id, profiles(locale)").in("slot_id", slotIds).in("status", ["paid", "packed"]);

  let sent = 0, failed = 0;
  for (const o of orders ?? []) {
    const profile = (Array.isArray(o.profiles) ? o.profiles[0] : o.profiles) as { locale?: string } | null;
    try {
      await sendPickupReminder(o.id, profile?.locale === "en" ? "en" : "zh");
      sent++;
    } catch (e) {
      failed++;
      console.error("[reminder] failed", o.id, e);
    }
  }
  return NextResponse.json({ sent, failed });
}
