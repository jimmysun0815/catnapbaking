import { getCurrentBatch, getProductsForAdmin, getFlavoursForAdmin, effectivePrice, usingDemoData } from "@/lib/data";
import { requireAdmin } from "@/lib/admin-guard";
import { VariantRow, NewVariantRow } from "@/components/VariantRow";
import { ProductEditor } from "@/components/ProductEditor";
import { FlavourManager } from "@/components/FlavourManager";

export const dynamic = "force-dynamic";

const MODE: Record<string, string> = {
  none: "不分口味",
  single: "分口味，顾客按口味选",
  mix: "分口味，顾客按口味选",
};

/**
 * 商品、规格、价格、促销、口味，全部在这一页维护，代码里不写死。
 * 关键规则：订单存价格快照，改价和促销都不影响历史订单和历史报表。
 */
export default async function ProductsAdmin() {
  await requireAdmin();
  const [products, flavours, batch] = await Promise.all([
    getProductsForAdmin(), getFlavoursForAdmin(), getCurrentBatch(),
  ]);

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
                  <span className="pill pill-quiet">口味：{MODE[p.flavour_mode]}</span>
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
                  <VariantRow key={v.id} variant={v} actualCents={effectivePrice(batch, v)} />
                ))}
                <NewVariantRow productId={p.id} />
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <section style={{ marginTop: 64 }}>
        <div className="admin-head">
          <div>
            <h2 style={{ margin: 0 }}>口味库</h2>
            <p className="admin-sub">
              所有做过、会做的口味都放在这里。每一期具体卖哪几个，在「批次」里建批次时勾选。
            </p>
          </div>
        </div>
        <FlavourManager flavours={flavours} />
      </section>

      <p className="admin-foot-note">
        促销价在起止时间内自动生效、到点自动恢复原价，时间按温哥华时间。优惠码作用在促销价之上（先打折，再用码）。
        商品、规格、口味都可以删除；已经有订单用到的删不掉，会提示改为下架。
        分口味的商品，每期卖哪几个口味在「批次」里勾选，没勾时默认卖口味库里全部上架的口味。
      </p>
    </>
  );
}
