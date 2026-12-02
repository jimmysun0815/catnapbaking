import { usingDemoData, getFlavoursForAdmin } from "@/lib/data";
import { serviceClient } from "@/lib/supabase";
import { BatchForm } from "@/components/BatchForm";
import { BatchStatusButtons } from "@/components/BatchStatusButtons";
import { BatchFlavours } from "@/components/BatchFlavours";
import { FlavourManager } from "@/components/FlavourManager";
import { requireAdmin } from "@/lib/admin-guard";
import { fmtDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  draft: "草稿", open: "开放中", closed: "已截单", completed: "已完成", cancelled: "已取消",
};

export default async function BatchesAdmin() {
  await requireAdmin();
  const db = serviceClient();

  const [{ data: batches }, allFlavours] = await Promise.all([
    db
      ? db.from("batches").select("*, pickup_slots(id), batch_flavours(flavour_id)")
          .order("opens_at", { ascending: false })
      : Promise.resolve({ data: null }),
    getFlavoursForAdmin(),
  ]);
  // 只有上架的口味能被批次选用
  const sellable = allFlavours.filter((f) => f.active ?? true);

  return (
    <>
      <div className="admin-head">
        <div>
          <div className="section-index">batches</div>
          <h1>批次</h1>
          <p className="admin-sub">
            一个批次就是一周：周日开单，周五中午截单，周五取货。先在口味库里建好口味，建批次时勾这一周卖哪几个，顾客下单时就在这几个里选。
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
                <tr key={b.id}>
                  <td>{b.name_zh}</td>
                  <td>
                    <span className={`pill ${b.status === "open" ? "pill-paid" : "pill-quiet"}`}>
                      {STATUS_LABEL[b.status] ?? b.status}
                    </span>
                  </td>
                  <td>{fmtDateTime(b.opens_at, "zh")}</td>
                  <td>{fmtDateTime(b.closes_at, "zh")}</td>
                  <td className="num">{b.capacity_boxes}</td>
                  <td className="num">{b.pickup_slots?.length ?? 0}</td>
                  <td>
                    <BatchFlavours batchId={b.id} flavours={sellable}
                      selected={((b.batch_flavours ?? []) as { flavour_id: string }[])
                        .map((r) => r.flavour_id).filter((id) => sellable.some((f) => f.id === id))} />
                  </td>
                  <td><BatchStatusButtons id={b.id} status={b.status} /></td>
                </tr>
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
        <BatchForm flavours={sellable} dbReady={!usingDemoData} />
      </section>
    </>
  );
}
