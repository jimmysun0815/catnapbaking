import Link from "next/link";
import { getBakeableBatches, getBatchById, getOrders } from "@/lib/data";
import { requireAdmin } from "@/lib/admin-guard";
import { fmtDay, fmtSlot } from "@/lib/time";
import { isWeChatDay } from "@/lib/pickup";
import { itemLabel } from "@/lib/order-label";

export const dynamic = "force-dynamic";

const PAID = ["paid", "packed", "picked_up", "no_show"];

/** 截单后照着这张表烤。块数决定和面量，盒数决定装盒 */
export default async function BakeSheet({ searchParams }: { searchParams: Promise<{ batch?: string }> }) {
  await requireAdmin();
  const { batch: wanted } = await searchParams;
  // 默认是截单最早、还没完成的那批（正要烤的）；同时开着后面几批时可以切过去看订了多少
  const list = await getBakeableBatches();
  const chosen = list.find((b) => b.id === wanted) ?? list[0];
  const batch = chosen ? await getBatchById(chosen.id) : null;
  if (!batch) return <p className="admin-sub">当前没有要烤的批次（开放中或已截单的）。</p>;

  const orders = (await getOrders(batch.id)).filter((o) => PAID.includes(o.status));

  const byVariant = new Map<string, { name: string; boxes: number; cookies: number }>();
  for (const o of orders) {
    for (const i of o.items) {
      const cur = byVariant.get(i.variant_id) ?? { name: i.variant_name_zh, boxes: 0, cookies: 0 };
      cur.boxes += i.quantity;
      cur.cookies += i.quantity * i.cookie_count;
      byVariant.set(i.variant_id, cur);
    }
  }
  // 按口味汇总：和面是按口味分开和的，这张表才是真正照着烤的。
  // 混装盒按下单时记下的配比拆回各口味：一盒「经典 6 + 抹茶 6」算经典 6 块、抹茶 6 块
  const byFlavour = new Map<string, { name: string; boxes: number; mixCookies: number; cookies: number }>();
  // 按「规格 + 口味」汇总：装盒时照着这张表分
  const byLine = new Map<string, { name: string; boxes: number }>();
  for (const o of orders) {
    for (const i of o.items) {
      const fKey = i.flavour_id ?? "-";
      if (i.mix_split?.length) {
        for (const part of i.mix_split) {
          const f = byFlavour.get(part.flavour_id)
            ?? { name: part.name_zh, boxes: 0, mixCookies: 0, cookies: 0 };
          f.mixCookies += i.quantity * part.count;
          f.cookies += i.quantity * part.count;
          byFlavour.set(part.flavour_id, f);
        }
      } else {
        const f = byFlavour.get(fKey)
          ?? { name: i.flavours?.name_zh ?? "不分口味", boxes: 0, mixCookies: 0, cookies: 0 };
        f.boxes += i.quantity;
        f.cookies += i.quantity * i.cookie_count;
        byFlavour.set(fKey, f);
      }

      const lKey = `${i.variant_id}|${fKey}`;
      const l = byLine.get(lKey) ?? { name: itemLabel(i), boxes: 0 };
      l.boxes += i.quantity;
      byLine.set(lKey, l);
    }
  }

  const totalCookies = [...byVariant.values()].reduce((s, v) => s + v.cookies, 0);
  const totalBoxes = [...byVariant.values()].reduce((s, v) => s + v.boxes, 0);
  // 简报里成本按 10% 损耗计，烘焙也多做一点
  const withSpare = Math.ceil(totalCookies * 1.1);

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

      <div className="stat-grid" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
        <div className="stat stat-accent">
          <div className="stat-key">要烤</div>
          <div className="stat-val" style={{ fontSize: 40 }}>{withSpare}</div>
          <div className="stat-note">块 · 含 10% 损耗</div>
        </div>
        <div className="stat">
          <div className="stat-key">订单需要</div>
          <div className="stat-val" style={{ fontSize: 40 }}>{totalCookies}</div>
          <div className="stat-note">块</div>
        </div>
        <div className="stat">
          <div className="stat-key">装盒</div>
          <div className="stat-val" style={{ fontSize: 40 }}>{totalBoxes}</div>
          <div className="stat-note">盒</div>
        </div>
      </div>

      <section style={{ marginTop: 46 }}>
        <h2>按口味（和面照这张）</h2>
        <table className="admin-table" style={{ marginTop: 16 }}>
          <thead>
            <tr><th>口味</th><th className="num">整盒</th><th className="num">混装里的块数</th><th className="num">曲奇块数</th><th className="num">含 10% 损耗</th></tr>
          </thead>
          <tbody>
            {[...byFlavour.entries()].map(([k, v]) => (
              <tr key={k}>
                <td>{v.name}</td>
                <td className="num">{v.boxes}</td>
                <td className="num">{v.mixCookies || "—"}</td>
                <td className="num">{v.cookies}</td>
                <td className="num">{Math.ceil(v.cookies * 1.1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section style={{ marginTop: 46 }}>
        <h2>按规格和口味（装盒照这张）</h2>
        <table className="admin-table" style={{ marginTop: 16 }}>
          <thead>
            <tr><th>规格 · 口味</th><th className="num">盒数</th></tr>
          </thead>
          <tbody>
            {[...byLine.entries()].map(([k, v]) => (
              <tr key={k}>
                <td>{v.name}</td>
                <td className="num">{v.boxes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section style={{ marginTop: 46 }}>
        <h2>按规格</h2>
        <table className="admin-table" style={{ marginTop: 16 }}>
          <thead>
            <tr><th>规格</th><th className="num">盒数</th><th className="num">曲奇块数</th></tr>
          </thead>
          <tbody>
            {[...byVariant.values()].map((v) => (
              <tr key={v.name}>
                <td>{v.name}</td>
                <td className="num">{v.boxes}</td>
                <td className="num">{v.cookies}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section style={{ marginTop: 46, maxWidth: 460 }}>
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
