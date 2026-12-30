import { NextResponse } from "next/server";
import { fail } from "@/lib/admin-api";
import { isMarketRequest } from "@/lib/admin-guard";
import { getFlavoursForAdmin } from "@/lib/data";
import { ETRANSFER_EMAIL, ETRANSFER_PAYEE } from "@/lib/etransfer";
import { marketSummary } from "@/lib/market";
import { getMarketEvents, syncPendingTaps } from "@/lib/market-server";
import { stripe } from "@/lib/stripe";

export const dynamic = "force-dynamic";

/** 收银 App 打开和刷新时要的全部数据：还没结束的活动，带口味、合计和最近的流水 */
export async function GET() {
  if (!(await isMarketRequest())) return fail("这个 App 的密钥已经失效，请重新安装最新版。", 403);

  const [first, flavours] = await Promise.all([getMarketEvents(), getFlavoursForAdmin()]);
  if (!first.ready) return fail("读取活动失败，请稍后再试。", 503);
  let { events, sales } = first;

  // 上次碰卡时断网或关机，可能有钱到了但没记上的，先补齐再算合计
  const s = stripe();
  const hanging = new Set(sales.filter((x) => x.status === "pending" && x.method === "card_tap").map((x) => x.event_id));
  if (s && hanging.size) {
    await Promise.all([...hanging].map((id) => syncPendingTaps(s, id)));
    ({ events, sales } = await getMarketEvents());
  }

  return NextResponse.json({
    etransfer: { email: ETRANSFER_EMAIL, payee: ETRANSFER_PAYEE },
    events: events.filter((e) => !e.closed).map((e) => {
      const own = sales.filter((x) => x.event_id === e.id);
      const sum = marketSummary(e, own);
      return {
        ...e,
        flavours: flavours
          .filter((f) => !f.is_mix && (f.active !== false || f.id in e.stock))
          .map((f) => ({
            id: f.id, name: f.name_zh, sold: sum.byFlavour[f.id] ?? 0,
            left: f.id in e.stock ? e.stock[f.id] - (sum.byFlavour[f.id] ?? 0) : null,
          })),
        summary: { revenue: sum.revenue, cookies: sum.cookies, count: sum.count, donation: sum.donation, byMethod: sum.byMethod },
        sales: own.slice(0, 100),
      };
    }),
  });
}
