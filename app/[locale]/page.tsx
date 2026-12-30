import { getFlavours, getOpenBatches, getProducts } from "@/lib/data";
import { getSessionUser } from "@/lib/supabase/server";
import { Home } from "@/components/Home";
import { ChristmasHero } from "@/components/ChristmasHero";
import { findChristmasBatch } from "@/lib/christmas";
import { batchOrderPath } from "@/lib/batch-link";
import { getIsTeaser } from "@/lib/site-mode";

// 实时数据：库存必须每次请求重新读取，静态化会导致超卖
export const dynamic = "force-dynamic";

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  // 首页只展示本周批次；后面提前开的几批只在取货区块给一个小入口
  const [{ main: batch, others, params: batchParams }, products, flavours, user, isTeaser] = await Promise.all([
    getOpenBatches(), getProducts(), getFlavours(), getSessionUser(), getIsTeaser(),
  ]);
  const product = products[0];
  const nav = user ? { name: user.name, email: user.email, isAdmin: user.isAdmin } : null;

  const loc = locale === "zh" ? "zh" : "en";

  // 圣诞批次开着就换上圣诞头图，截单后自动回到常驻首页（lib/christmas.ts）
  const xmas = isTeaser ? null : findChristmasBatch([batch, ...others].filter((b) => b !== null));
  const hero = xmas
    ? <ChristmasHero locale={loc} batch={xmas} href={batchOrderPath(loc, batchParams[xmas.id] ?? xmas.id)} />
    : undefined;

  return (
    <Home locale={loc} batch={batch} batchParam={batch ? batchParams[batch.id] ?? batch.id : null} product={product} flavours={flavours} user={nav}
      moreBatches={others.length} hero={hero} />
  );
}
