import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron";
import { serviceClient } from "@/lib/supabase";
import { dueForCompletion, lastPickupDay } from "@/lib/batch-lifecycle";

/**
 * 每天一次：最后取货日过去两天的批次，自动标成「已完成」。
 *
 * 只动开放中和已截单的批次。标完成之后：
 *   - 烘焙清单、后台手动加单的批次列表里不再出现
 *   - 订单页里这一批默认收起
 *   - 订单本身不动：没来取的单还是「已付款」，取货开关和备注照常能用
 * 想撤销就在后台「批次」里手动改回去，这个任务只会往前推，不会再碰已完成的批次。
 */
export async function GET(req: Request) {
  if (!authorizeCron(req)) return new NextResponse("unauthorized", { status: 401 });
  const db = serviceClient();
  if (!db) return NextResponse.json({ completed: [], note: "demo mode" });

  const { data: batches, error } = await db.from("batches")
    .select("id, name_zh, closes_at, pickup_slots(starts_at)")
    .in("status", ["open", "closed"]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const now = new Date();
  const due = (batches ?? []).filter((b) => {
    const starts = ((b.pickup_slots ?? []) as { starts_at: string }[]).map((s) => s.starts_at);
    return dueForCompletion(lastPickupDay(starts, b.closes_at), now);
  });
  if (due.length === 0) return NextResponse.json({ completed: [] });

  const { data: done, error: upErr } = await db.from("batches")
    .update({ status: "completed" })
    .in("id", due.map((b) => b.id))
    .in("status", ["open", "closed"])        // 期间被人手动改过的不覆盖
    .select("id, name_zh");
  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 });

  for (const b of done ?? []) console.info("[cron] 批次自动结束", b.name_zh);
  return NextResponse.json({ completed: (done ?? []).map((b) => b.name_zh) });
}
