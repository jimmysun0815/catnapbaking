import { NextResponse } from "next/server";
import { z } from "zod";
import { serviceClient } from "@/lib/supabase";
import { syncEtransfers } from "@/lib/etransfer-server";
import { gmailConfigured } from "@/lib/gmail";

/**
 * 付款页开着的时候每 10 秒叫一次：顺手读一次收款邮箱，顾客转完账很快就能看到确认。
 *
 * 全站限流：10 秒内最多真正读一次 Gmail（用 site_settings.gmail_last_sync_at 抢锁，
 * 多个顾客同时开着付款页也只读一次）。和每 15 秒的定时任务并发也没关系：
 * 同一封邮件 / 同一个参考号只会入库一次，确认收款按事件 id 去重。
 *
 * 不需要登录：只回这张单的状态，不回其他信息；订单号本身就是顾客手里的凭据。
 */
export const maxDuration = 30;

const THROTTLE_MS = 10_000;
const Body = z.object({ orderNo: z.string().trim().min(3).max(40) });

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const db = serviceClient();
  if (!db) return NextResponse.json({ status: "pending" });

  const status = async () => {
    const { data } = await db.from("orders").select("status, payment_method")
      .eq("order_no", parsed.data.orderNo).maybeSingle();
    return data?.payment_method === "etransfer" ? (data.status as string) : null;
  };

  const before = await status();
  if (before !== "pending") return NextResponse.json({ status: before ?? "unknown" });
  if (!gmailConfigured) return NextResponse.json({ status: before });

  // 抢锁：上次读邮箱超过 10 秒才轮到这次
  const cutoff = new Date(Date.now() - THROTTLE_MS).toISOString();
  const { data: claimed } = await db.from("site_settings")
    .update({ gmail_last_sync_at: new Date().toISOString() })
    .eq("id", 1)
    .or(`gmail_last_sync_at.is.null,gmail_last_sync_at.lt.${cutoff}`)
    .select("id");
  if (!claimed?.length) return NextResponse.json({ status: before });

  await syncEtransfers().catch((e) => console.error("[etransfer/poll] 读邮箱失败", e));
  return NextResponse.json({ status: (await status()) ?? "unknown" });
}
