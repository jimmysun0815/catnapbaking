import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron";
import { expireOverdueEtransfers, syncEtransfers } from "@/lib/etransfer-server";

/**
 * e-Transfer 定时任务。由 Supabase 的 pg_cron 每 15 秒调用（见迁移 016、017），
 * 只在有 e-Transfer 单待付款、或最近 3 天有单过期时才会被叫醒。
 *
 *   1. 超过付款期限的单：释放名额、退券、通知店主
 *   2. 读收款邮箱里新到的 Interac 通知，逐笔对账
 *
 * 先过期再对账：同一分钟里刚好过期又刚好到账的单，对账时会按「迟到的钱」救回来并提醒核对产能。
 */
export const maxDuration = 60;

export async function POST(req: Request) { return run(req); }
export async function GET(req: Request) { return run(req); }

async function run(req: Request) {
  if (!authorizeCron(req)) return new NextResponse("unauthorized", { status: 401 });
  const expired = await expireOverdueEtransfers().catch((e) => {
    console.error("[cron/etransfer] 释放过期订单失败", e);
    return -1;
  });
  const sync = await syncEtransfers();
  return NextResponse.json({ ok: !sync.error, expired, ...sync });
}
