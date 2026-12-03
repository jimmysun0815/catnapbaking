import { NextResponse } from "next/server";
import { isConfigured, canWrite, serviceClient } from "@/lib/supabase";
import { stripeConfigured } from "@/lib/stripe";
import { mockPaymentsEnabled } from "@/lib/payments";
import { getSiteMode } from "@/lib/site-mode";
import { emailConfig } from "@/lib/email";

/**
 * 配完环境变量后打开 /api/health 自检。
 * 只报告「配没配上、连不连得通、表在不在」，不回显任何密钥。
 */
export async function GET() {
  const checks: Record<string, unknown> = {
    site_mode: await getSiteMode(),
    supabase_configured: isConfigured,
    supabase_can_write: canWrite,
    stripe_configured: stripeConfigured,
    // 只看密钥前缀判断沙盒还是正式，不回显密钥本身
    stripe_mode: !stripeConfigured ? "none"
      : /^(sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY ?? "") ? "test (sandbox)"
      : /^(sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY ?? "") ? "LIVE"
      : "unknown",
    mock_payments: mockPaymentsEnabled,
    stripe_webhook_secret_set: Boolean(process.env.STRIPE_WEBHOOK_SECRET),
    // 排查「后台明明配了却读不到」用：只列变量名，不回显任何值。
    // 名字对不上（多空格、大小写、叫法不同）一眼就能看出来
    stripe_env_names: Object.keys(process.env).filter((k) => /stripe/i.test(k)).sort(),
    // 线上域名走的是 production。变量只勾了 Preview 时，这里会看到读不到
    deploy_env: process.env.VERCEL_ENV ?? "local",
    deploy_commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
    resend_configured: Boolean(process.env.RESEND_API_KEY),
    // 只给域名：Resend 只能从验证过的域名发信，域名对不上所有邮件都会被拒
    email_from_domain: (await emailConfig()).fromDomain,
    email_from_source: (await emailConfig()).sender.source,
    cron_secret_set: Boolean(process.env.CRON_SECRET),
    // 区分「没有这个变量」和「变量存在但值是空的」。只列名字和是否为空，不回显值
    cron_env: Object.keys(process.env).filter((k) => /cron/i.test(k)).sort()
      .map((k) => `${k}${process.env[k] ? "" : " (empty)"}`),
    // 每次部署都不一样，用来确认「重新部署」真的生效了
    deploy_id: process.env.VERCEL_DEPLOYMENT_ID?.slice(-8) ?? null,
    data_source: isConfigured ? "supabase" : "demo seed",
  };

  const db = serviceClient();
  if (db) {
    const tables = ["products", "variants", "flavours", "batches", "pickup_slots", "orders", "order_items"];
    const found: Record<string, number | string> = {};
    for (const t of tables) {
      const { count, error } = await db.from(t).select("*", { count: "exact", head: true });
      found[t] = error ? `ERROR: ${error.message}` : (count ?? 0);
    }
    checks.tables = found;

    const { data: openBatch } = await db
      .from("batches").select("id, name_zh, status").eq("status", "open").maybeSingle();
    checks.open_batch = openBatch?.name_zh ?? null;
    if (!openBatch) checks.next_step = "还没有开放的批次，去 /admin/batches 建一个";
  } else {
    checks.next_step = isConfigured
      ? "只配了 publishable key，服务端写不了。补上 SUPABASE_SECRET_KEY"
      : "还没配 Supabase，把 .env.example 复制成 .env.local 填好后重启 dev";
  }

  return NextResponse.json(checks, { status: 200 });
}
