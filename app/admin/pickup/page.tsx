import Link from "next/link";
import { getOrders } from "@/lib/data";
import { requireAdmin } from "@/lib/admin-guard";
import { serviceClient } from "@/lib/supabase";
import { BATCHES } from "@/lib/seed";
import { fmtDay } from "@/lib/time";
import { PickupBoard, type PickupOrder } from "@/components/PickupBoard";

export const dynamic = "force-dynamic";

/** 付了款、等着取或已经处理过的单。没付款和已退款的不出现在取货单上 */
const FULFILMENT = ["paid", "packed", "picked_up", "no_show"];

type BatchInfo = {
  id: string; name_zh: string; status: string; closes_at: string;
  slots: { id: string; starts_at: string; ends_at: string }[];
};

/**
 * 取货核对单：取货当天对着它发货，记谁取了、谁没来、有什么备注。
 * 和「订单」页分开：订单页是查账用的，这一页是站在门口用的。
 */
export default async function PickupAdmin({
  searchParams,
}: { searchParams: Promise<{ batch?: string }> }) {
  await requireAdmin();
  const { batch: wanted } = await searchParams;
  const db = serviceClient();

  const batches: BatchInfo[] = db
    ? ((await db.from("batches")
        .select("id, name_zh, status, closes_at, pickup_slots(id, starts_at, ends_at)")
        .neq("status", "draft").order("opens_at", { ascending: false }).limit(12)).data ?? [])
        .map((b) => ({ ...b, slots: b.pickup_slots ?? [] })) as BatchInfo[]
    : (BATCHES as unknown as BatchInfo[]);

  // 默认打开「已截单、等取货」的那一批；没有的话是正在开放的；再没有就是最近的一批
  const batch = batches.find((b) => b.id === wanted)
    ?? batches.find((b) => b.status === "closed")
    ?? batches.find((b) => b.status === "open")
    ?? batches[0];

  const orders = batch
    ? (await getOrders(batch.id)).filter((o) => FULFILMENT.includes(o.status)) as unknown as PickupOrder[]
    : [];

  return (
    <>
      <div className="admin-head">
        <div>
          <div className="section-index">pickup</div>
          <h1>取货核对</h1>
          <p className="admin-sub">
            顾客来了，搜名字或手机尾号，点「已取货」。点错了可以撤销；有情况就写在备注里。
          </p>
        </div>
      </div>

      {batches.length > 1 && (
        <div className="chip-row" style={{ marginTop: 18 }}>
          {batches.map((b) => (
            <Link key={b.id} href={`/admin/pickup?batch=${b.id}`}
              className={`pay-method chip-sm ${b.id === batch?.id ? "is-on" : ""}`}>
              {b.name_zh}
            </Link>
          ))}
        </div>
      )}

      {!batch ? (
        <p className="notice-box" style={{ marginTop: 24 }}>还没有批次。</p>
      ) : (
        <>
          <p className="admin-sub" style={{ marginTop: 16 }}>
            {batch.name_zh} · 截单 {fmtDay(batch.closes_at, "zh")}
          </p>
          {/* key 跟着批次走：切换批次时整块重建，不会带着上一批的搜索词和状态 */}
          <PickupBoard key={batch.id} orders={orders.map((o) => ({
            ...o, admin_note: o.admin_note ?? null, picked_up_at: o.picked_up_at ?? null,
          }))} slots={batch.slots} />
        </>
      )}
    </>
  );
}
