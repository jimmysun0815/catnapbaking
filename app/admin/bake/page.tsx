import Link from "next/link";
import { getBakeableBatches, getBatchById, getFlavours, getOrders, getProducts } from "@/lib/data";
import { requireAdmin } from "@/lib/admin-guard";
import { fmtDay, fmtSlot } from "@/lib/time";
import { isWeChatDay } from "@/lib/pickup";
import { mixComponents, mixLabel, offeredFlavours, splitMix } from "@/lib/mix";
import { recipeFor } from "@/lib/recipes";
import { BakePlanner, type BakeFlavour, type BakeLine } from "@/components/BakePlanner";
import type { Flavour } from "@/lib/types";

export const dynamic = "force-dynamic";

const PAID = ["paid", "packed", "picked_up", "no_show"];

/** 一盒混装怎么分，口径和下单页一样 */
function splitMixFor(offered: Flavour[]) {
  const comps = mixComponents(offered);
  return (cookieCount: number) => (comps.length >= 2 ? splitMix(cookieCount, comps) : []);
}

/** 截单后照着这张表烤：一共几盒、怎么装盒、每个口味要和几份面、每样料多少克 */
export default async function BakeSheet({ searchParams }: { searchParams: Promise<{ batch?: string }> }) {
  await requireAdmin();
  const { batch: wanted } = await searchParams;
  // 默认是截单最早、还没完成的那批（正要烤的）；同时开着后面几批时可以切过去看订了多少
  const list = await getBakeableBatches();
  const chosen = list.find((b) => b.id === wanted) ?? list[0];
  const batch = chosen ? await getBatchById(chosen.id) : null;
  if (!batch) return <p className="admin-sub">当前没有要烤的批次（开放中或已截单的）。</p>;

  const orders = (await getOrders(batch.id)).filter((o) => PAID.includes(o.status));

  const [products, allFlavours] = await Promise.all([getProducts(), getFlavours()]);
  const offered = offeredFlavours(batch, allFlavours);
  const mixParts = splitMixFor(offered);

  // 装盒的每一行（规格 + 口味）。先放订单里有的，再补上这期能卖但还没人订的组合，
  // 这样手动加盒数时任何组合都能加
  const lines = new Map<string, BakeLine>();
  for (const o of orders) {
    for (const i of o.items) {
      const parts = i.mix_split?.length
        ? i.mix_split.map((p) => ({ flavourId: p.flavour_id, count: p.count }))
        : [{ flavourId: i.flavour_id ?? "-", count: i.cookie_count }];
      const key = `${i.variant_id}|${i.flavour_id ?? "-"}|${parts.map((p) => `${p.flavourId}:${p.count}`).join(",")}`;
      const l = lines.get(key) ?? {
        key,
        label: `${i.variant_name_zh}${i.flavours ? ` · ${i.flavours.name_zh}` : ""}`,
        sub: i.mix_split?.length ? mixLabel(i.mix_split, "zh") : undefined,
        ordered: 0, parts,
      };
      l.ordered += i.quantity;
      lines.set(key, l);
    }
  }
  for (const p of products) {
    for (const v of p.variants) {
      const choices = p.flavour_mode === "none" ? [null] : offered;
      for (const f of choices) {
        const split = f?.is_mix ? mixParts(v.cookie_count) : null;
        if (f?.is_mix && !split?.length) continue;
        const parts = split
          ? split.map((s) => ({ flavourId: s.flavour_id, count: s.count }))
          : [{ flavourId: f?.id ?? "-", count: v.cookie_count }];
        const key = `${v.id}|${f?.id ?? "-"}|${parts.map((x) => `${x.flavourId}:${x.count}`).join(",")}`;
        if (lines.has(key)) continue;
        lines.set(key, {
          key, label: `${v.name_zh}${f ? ` · ${f.name_zh}` : ""}`,
          sub: split ? mixLabel(split, "zh") : undefined, ordered: 0, parts,
        });
      }
    }
  }

  // 要和面的口味：出现在任何一行里的单一口味
  const names = new Map<string, { name: string; slug: string | null }>(
    allFlavours.map((f) => [f.id, { name: f.name_zh, slug: f.slug }]),
  );
  for (const o of orders) for (const i of o.items) {
    for (const p of i.mix_split ?? []) if (!names.has(p.flavour_id)) names.set(p.flavour_id, { name: p.name_zh, slug: null });
    if (i.flavour_id && i.flavours && !names.has(i.flavour_id)) names.set(i.flavour_id, { name: i.flavours.name_zh, slug: null });
  }
  const flavourIds = [...new Set([...lines.values()].flatMap((l) => l.parts.map((p) => p.flavourId)))];
  const bakeFlavours: BakeFlavour[] = flavourIds.map((id) => {
    const n = names.get(id);
    return { id, name: n?.name ?? "不分口味", recipe: recipeFor(n?.slug) };
  });

  const bySlot = new Map<string, number>();
  for (const o of orders) if (o.slot_id) bySlot.set(o.slot_id, (bySlot.get(o.slot_id) ?? 0) + 1);
  // 选了「之后联系约时间」的单没挂时段，要在微信上一个个约
  const laterCount = orders.filter((o) => !o.slot_id).length;

  return (
    <>
      <div className="admin-head">
        <div>
          <div className="section-index">bake sheet</div>
          <h1>烘焙清单</h1>
          <p className="admin-sub">{batch.name_zh} · {fmtDay(batch.closes_at, "zh")} 截单</p>
        </div>
      </div>

      {list.length > 1 && (
        <div className="cust-chips" style={{ margin: "0 0 18px" }} role="group" aria-label="切换批次">
          {list.map((b) => (
            <Link key={b.id} href={`/admin/bake?batch=${b.id}`}
              className={`cust-chip ${b.id === batch.id ? "is-on" : ""}`}>
              {fmtDay(b.closes_at, "zh")} 截单{b.status === "closed" ? "（已截单）" : ""}
            </Link>
          ))}
        </div>
      )}

      <BakePlanner batchId={batch.id} lines={[...lines.values()]} flavours={bakeFlavours} />

      <section className="bake-section" style={{ maxWidth: 460 }}>
        <h2>取货时段分布</h2>
        <table className="admin-table" style={{ marginTop: 16 }}>
          <tbody>
            {batch.slots.map((s) => (
              <tr key={s.id}>
                <td>{isWeChatDay(s.starts_at)
                  ? `${fmtDay(s.starts_at, "zh")}（微信约时间）`
                  : fmtSlot(s.starts_at, s.ends_at, "zh")}</td>
                <td className="num">{bySlot.get(s.id) ?? 0} 单</td>
              </tr>
            ))}
            <tr>
              <td>之后联系约时间</td>
              <td className="num">{laterCount} 单</td>
            </tr>
          </tbody>
        </table>
      </section>
    </>
  );
}
