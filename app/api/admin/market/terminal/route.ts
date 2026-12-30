import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { fail } from "@/lib/admin-api";
import { isMarketRequest } from "@/lib/admin-guard";
import { stripe } from "@/lib/stripe";

/** Stripe 要求每台收款设备归属一个地点。整个线下摊位共用一个，第一次用时自动建 */
const LOCATION_TAG = "market";

async function locationId(s: Stripe): Promise<string> {
  for await (const l of s.terminal.locations.list({ limit: 100 })) {
    if (l.metadata?.catnap === LOCATION_TAG) return l.id;
  }
  const made = await s.terminal.locations.create({
    display_name: "Cat Nap Baking 线下活动",
    address: {
      line1: "170-7771 Westminster Hwy", city: "Richmond", state: "BC", country: "CA", postal_code: "V6X 3Y5",
    },
    metadata: { catnap: LOCATION_TAG },
  }, { idempotencyKey: "catnap-market-location" });
  return made.id;
}

// 出错用 500，不用 502：Cloudflare 会把 502 的内容换成它自己的错误页，App 就看不到原因了
/** 收银 App 连接 Stripe 碰卡用的一次性令牌和地点。SDK 随时可能来要新的，不能缓存 */
export async function POST() {
  if (!(await isMarketRequest())) return fail("forbidden", 403);
  const s = stripe();
  if (!s) return fail("还没有配置 Stripe。", 503);
  try {
    const [token, location] = await Promise.all([s.terminal.connectionTokens.create(), locationId(s)]);
    return NextResponse.json({ secret: token.secret, location });
  } catch (e) {
    return fail(`连接 Stripe 失败：${e instanceof Error ? e.message : String(e)}`, 500);
  }
}
