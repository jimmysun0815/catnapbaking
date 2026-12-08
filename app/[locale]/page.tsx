import { getFlavours, getOpenBatches, getProducts } from "@/lib/data";
import { getSessionUser } from "@/lib/supabase/server";
import { Home } from "@/components/Home";

// 实时数据：库存必须每次请求重新读取，静态化会导致超卖
export const dynamic = "force-dynamic";

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  // 首页只展示本周批次；后面提前开的几批只在取货区块给一个小入口
  const [{ main: batch, others }, products, flavours, user] = await Promise.all([
    getOpenBatches(), getProducts(), getFlavours(), getSessionUser(),
  ]);
  const product = products[0];
  const nav = user ? { name: user.name, email: user.email, isAdmin: user.isAdmin } : null;

  return (
    <Home locale={locale === "zh" ? "zh" : "en"} batch={batch} product={product} flavours={flavours} user={nav}
      moreBatches={others.length} />
  );
}
