import { NextResponse } from "next/server";
import { z } from "zod";
import { adminRequest, fail } from "@/lib/admin-api";

/**
 * 取货核对用：改一张订单的取货状态和备注。
 *
 * 只在「已付款之后」的几个状态之间切换：
 *   paid 已付款 → packed 已打包 → picked_up 已取货
 *   no_show 到点没来
 * 待付款、已过期、已取消、已退款的单不归这里管，接口不会动它们 ——
 * 否则手一滑就能把一张没付钱的单标成已取货。
 */
const FULFILMENT = ["paid", "packed", "picked_up", "no_show"] as const;

const Body = z.object({
  id: z.string().uuid(),
  status: z.enum(FULFILMENT).optional(),
  // null 或空串 = 清空备注
  admin_note: z.string().trim().max(500).nullable().optional(),
});

export async function PATCH(req: Request) {
  const r = await adminRequest(req, Body);
  if ("error" in r) return r.error;
  const { db, body: b } = r;

  const patch: Record<string, unknown> = {};
  if (b.status) {
    patch.status = b.status;
    // 取货时间只在标成已取货时记，撤销就清掉
    patch.picked_up_at = b.status === "picked_up" ? new Date().toISOString() : null;
  }
  if (b.admin_note !== undefined) patch.admin_note = b.admin_note || null;
  if (Object.keys(patch).length === 0) return fail("没有要改的内容", 400);

  const { data, error } = await db.from("orders")
    .update(patch).eq("id", b.id).in("status", [...FULFILMENT])
    .select("id, status, picked_up_at, admin_note");
  if (error) return fail(error.message);
  if (!data?.length) return fail("这张订单不在可取货的状态（可能没付款或已退款），请刷新页面。", 409);

  return NextResponse.json({ ok: true, order: data[0] });
}
