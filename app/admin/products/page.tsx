import { getCurrentBatch, getFlavoursForAdmin, getProductsForAdmin, effectivePrice, usingDemoData } from "@/lib/data";
import { requireAdmin } from "@/lib/admin-guard";
import { VariantRow, NewVariantRow } from "@/components/VariantRow";
import { ProductEditor } from "@/components/ProductEditor";

export const dynamic = "force-dynamic";


/**
 * 商品、规格、价格、促销在这一页维护。口味跟批次走，在批次页管。
 * 关键规则：订单存价格快照，改价和促销都不影响历史订单和历史报表。
 */
export default async function ProductsAdmin() {
  await requireAdmin();
  const [products, batch, allFlavours] = await Promise.all([
    getProductsForAdmin(), getCurrentBatch(), getFlavoursForAdmin(),
  ]);
  // 每个上架口味都可以单独定价（含混装）
  const flavours = allFlavours.filter((f) => f.active ?? true);

  return (
    <>
      <div className="admin-head">
        <div>
          <div className="section-index">catalogue</div>
          <h1>商品与价格</h1>
          <p className="admin-sub">
            这里管卖什么、卖多少钱、打不打折。改动立即对新订单生效；
            已下单的订单保留下单时的价格，历史报表不受影响。每次改价和促销变动都会记审计。
          </p>
        </div>
        <ProductEditor />
      </div>

      {usingDemoData && (
        <p className="notice-box" style={{ marginTop: 24 }}>
          当前是演示数据，保存和上传都不会生效。接上数据库后才能真正编辑。
        </p>
      )}

      {products.map((p) => (
        <section key={p.id} style={{ marginTop: 44 }}>
          <div className="admin-head">
            <div style={{ alignItems: "center", display: "flex", gap: 14 }}>
              {p.image_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.image_url} alt="" className="image-thumb image-thumb-sm" />
              )}
              <div>
                <h2 style={{ margin: 0 }}>
                  {p.name_zh}{" "}
                  <span style={{ color: "#826b5a", fontSize: 12, fontWeight: 400 }}>{p.name_en}</span>
                </h2>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                  {(p.active ?? true)
                    ? <span className="pill pill-paid">上架中</span>
                    : <span className="pill pill-warn">已下架</span>}
                  {p.variants.every((v) => !(v.active ?? true)) && (
                    <span className="pill pill-warn">没有上架的规格，前台不显示</span>
                  )}
                </div>
              </div>
            </div>
            <ProductEditor product={p} />
          </div>

          <div className="table-scroll" style={{ marginTop: 16 }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>规格</th><th>SKU</th><th className="num">每盒块数</th>
                  <th className="num">常规价</th><th>促销</th>
                  <th className="num">顾客现在付</th><th className="num" />
                </tr>
              </thead>
              <tbody>
                {p.variants.map((v) => (
                  <VariantRow key={v.id} variant={v} actualCents={effectivePrice(batch, v)}
                    flavours={flavours}
                    flavourActual={flavours
                      .filter((f) => v.flavour_prices?.[f.id] != null)
                      .map((f) => ({ name: f.name_zh, cents: effectivePrice(batch, v, f.id) }))} />
                ))}
                <NewVariantRow productId={p.id} flavours={flavours} />
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <p className="admin-foot-note">
        促销价在起止时间内自动生效、到点自动恢复原价，时间按温哥华时间。优惠码作用在促销价之上（先打折，再用码）。
        商品和规格都可以删除；已经有订单用到的删不掉，会提示改为下架。
        口味不在这里管：在「批次」页建口味，并在建批次时勾选这一周卖哪几个。
        某个口味要卖不同的价，在规格的「编辑」里按口味填；「顾客现在付」下面的小字是单独定了价的口味。
      </p>
    </>
  );
}
