import { usingDemoData, getFlavoursForAdmin, splitOpen } from "@/lib/data";
import { batchOrderPath, batchParam } from "@/lib/batch-link";
import { batchFriday, upcomingWeeks } from "@/lib/batch-weeks";
import { SITE_URL } from "@/lib/site";
import type { BatchLink } from "@/components/BatchRow";
import { serviceClient } from "@/lib/supabase";
import { BatchForm } from "@/components/BatchForm";
import { BatchRow, type AdminBatch } from "@/components/BatchRow";
import { FlavourManager } from "@/components/FlavourManager";
import { requireAdmin } from "@/lib/admin-guard";

export const dynamic = "force-dynamic";


export default async function BatchesAdmin() {
  await requireAdmin();
  const db = serviceClient();

  const [{ data: batches }, allFlavours] = await Promise.all([
    db
      ? db.from("batches").select("*, pickup_slots(*), batch_flavours(flavour_id)")
          .order("opens_at", { ascending: false })
      : Promise.resolve({ data: null }),
    getFlavoursForAdmin(),
  ]);
  // 只有上架的口味能被批次选用
  const sellable = allFlavours.filter((f) => f.active ?? true);

  // 开放中的批次：截单最早的是「本周」（网站默认展示），其余是「提前预订」，各给一条可以发给顾客的链接
  const open = (batches ?? []).filter((b) => b.status === "open") as { id: string; closes_at: string }[];
  const { main, others } = splitOpen(open);
  const links = new Map<string, BatchLink>();
  for (const b of [main, ...others]) {
    if (!b) continue;
    const param = b === main ? null : batchParam(b, open);
    links.set(b.id, {
      role: b === main ? "main" : "ahead",
      zh: SITE_URL + batchOrderPath("zh", param),
      en: SITE_URL + batchOrderPath("en", param),
    });
  }

  return (
    <>
      <div className="admin-head">
        <div>
          <div className="section-index">batches</div>
          <h1>批次</h1>
          <p className="admin-sub">
            一个批次就是一周：周六 0 点开单，周五下午 3 点截单，同一个周五下午 5 点起自取。新建时选好是哪一周就行。先在口味库里建好口味，建批次时勾这一周卖哪几个，顾客下单时就在这几个里选。
            可以同时开放好几批：截单最早的那批是「本周」，网站默认展示它；后面的批次标「提前预订」，顾客在下单页点「预订其他批次」能看到，也可以复制链接单独发给顾客。
          </p>
        </div>
      </div>

      {batches && batches.length > 0 && (
        <div className="table-scroll" style={{ marginTop: 26 }}>
          <table className="admin-table">
            <thead>
              <tr>
                <th>名称</th><th>状态</th><th>开单</th><th>截单</th>
                <th className="num">产能</th><th className="num">时段</th><th>这一周的口味</th><th>操作</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => (
                <BatchRow key={b.id} flavours={sellable} link={links.get(b.id) ?? null} batch={{
                  id: b.id, name_zh: b.name_zh, name_en: b.name_en, status: b.status,
                  opens_at: b.opens_at, closes_at: b.closes_at, capacity_boxes: b.capacity_boxes,
                  pickup_address: b.pickup_address,
                  pickup_note_zh: b.pickup_note_zh, pickup_note_en: b.pickup_note_en,
                  slots: (b.pickup_slots ?? []) as AdminBatch["slots"],
                  flavour_ids: ((b.batch_flavours ?? []) as { flavour_id: string }[])
                    .map((r) => r.flavour_id).filter((id) => sellable.some((f) => f.id === id)),
                }} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {usingDemoData && (
        <p className="notice-box" style={{ marginTop: 26 }}>
          当前是演示模式，前台显示的是 <code>lib/seed.ts</code> 里的示例批次。
          接上 Supabase 后，这里创建的批次才会真正生效。
        </p>
      )}

      <section style={{ marginTop: 52 }}>
        <h2 style={{ margin: 0 }}>口味库</h2>
        <p className="admin-sub">
          做过的、会做的口味都建在这里。建好之后，在下面新建批次时勾选这一周要卖的。
        </p>
        <FlavourManager flavours={allFlavours} />
      </section>

      <section style={{ marginTop: 52 }}>
        <h2>新建批次</h2>
        <BatchForm flavours={sellable} dbReady={!usingDemoData} weeks={upcomingWeeks()}
          takenFridays={(batches ?? []).filter((b) => b.status !== "cancelled").map((b) => batchFriday(b.closes_at))} />
      </section>
    </>
  );
}
