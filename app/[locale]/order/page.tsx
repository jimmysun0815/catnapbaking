import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentBatch, getFlavours, getProducts } from "@/lib/data";
import { priceInfo } from "@/lib/pricing";
import { lineKey, offeredFlavours } from "@/lib/mix";
import { content } from "@/lib/content";
import { Header, Footer } from "@/components/SiteChrome";
import { getSessionUser } from "@/lib/supabase/server";
import { Countdown, PickupLine } from "@/components/BatchStatus";
import { OrderForm } from "@/components/OrderForm";
import type { Locale } from "@/lib/types";
import { getIsTeaser } from "@/lib/site-mode";
import { cancelOpenOrdersFor } from "@/lib/orders";
import { etransferVisibleTo } from "@/lib/etransfer-server";
import { isConfigured } from "@/lib/supabase";

// 实时库存，静态化会导致超卖
export const dynamic = "force-dynamic";

export default async function OrderPage({
  params, searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ cancelled?: string; failed?: string }>;
}) {
  const [{ locale: raw }, { cancelled, failed }] = await Promise.all([params, searchParams]);
  const locale = raw as Locale;

  // 预热期下单相关页面一律回首页
  if (await getIsTeaser()) redirect(`/${locale}`);
  const zh = locale === "zh";
  const t = content(locale);

  const user = await getSessionUser();

  // 从 Stripe 结账页退回来（cancel_url 带 cancelled）：立刻把那张没付的单撤掉。
  // 必须在读库存之前做，否则顾客看到的余量里还扣着他自己刚才占的那几盒，
  // 占的是最后几盒时甚至会直接看到「已售罄」
  if (cancelled && user) {
    const open = await getCurrentBatch();
    if (open) {
      await cancelOpenOrdersFor(user.id, open.id)
        .catch((e) => console.error("[order] 撤销未付款订单失败", e));
    }
  }

  const [batch, products, flavours, etransfer] = await Promise.all([
    getCurrentBatch(), getProducts(), getFlavours(),
    // 没对外开放时只有管理员看得到（测试用）；演示模式当作管理员
    etransferVisibleTo(user?.isAdmin ?? !isConfigured),
  ]);

  const notice = cancelled || failed
    ? (zh
        ? "这一单还没有付款，名额已经释放。你选的内容还在，确认后可以重新结账。"
        : "That order wasn't paid, so the spot has been released. Your selections are still here — check out again when you're ready.")
    : null;
  const nav = user ? { name: user.name, email: user.email, isAdmin: user.isAdmin } : null;

  // 预热期本页在上面已经 redirect 了，能走到这里必然是 live
  const shell = (children: React.ReactNode) => (
    <div className="site zh-site">
      <Header locale={locale} user={nav} isTeaser={false} />
      <main>{children}</main>
      <Footer locale={locale} isTeaser={false} />
    </div>
  );

  // 没有开放批次，或者后台把商品全下架了，都没有东西可卖
  if (!batch || products.length === 0) {
    return shell(
      <section className="empty-shell">
        <div className="section-index">next drop</div>
        <h1>{t.order.noBatch}</h1>
        <p>{t.order.noBatchDesc}</p>
        <Link href={`/${locale}`} className="order-button">{zh ? "返回首页" : "Back home"}</Link>
      </section>
    );
  }

  // 价格在服务端按统一规则算好（批次价 > 促销价 > 常规价，口味另有价的按差额平移），
  // 每个「规格 + 口味」一行，表单只负责展示
  const offered = offeredFlavours(batch, flavours);
  const pricing = Object.fromEntries(
    products.flatMap((p) => p.variants).flatMap((v) => [
      [lineKey(v.id), priceInfo(batch, v)],
      ...offered.map((f) => [lineKey(v.id, f.id), priceInfo(batch, v, f.id)]),
    ])
  );

  return shell(
    <section className="page-shell order-page">
      <div className="page-head">
        <div>
          <div className="section-index">{zh ? "本期开单" : "this week"}</div>
          <h1>{zh ? batch.name_zh : batch.name_en}</h1>
        </div>
        <Countdown
          closesAt={batch.closes_at}
          label={t.order.closesIn}
          closedLabel={t.order.closed}
          locale={locale}
        />
      </div>

      <PickupLine
        pickupLabel={t.order.pickupAt}
        pickupValue={batch.pickup_address}
      />

      <OrderForm
        locale={locale}
        batch={batch}
        products={products}
        flavours={flavours}
        pricing={pricing}
        signedIn={!!user}
        etransfer={etransfer}
        notice={notice}
        prefill={{ name: user?.name ?? "", phone: user?.phone ?? "", email: user?.email ?? "" }}
        t={{
          subtotal: t.order.subtotal, pickTime: t.order.pickTime,
          slotFull: t.order.slotFull, checkout: t.order.checkout,
          soldOut: t.order.soldOut, gstNote: t.order.gstNote,
        }}
      />

      {(zh ? batch.pickup_note_zh : batch.pickup_note_en) && (
        <p className="admin-foot-note" style={{ maxWidth: 620 }}>
          {zh ? batch.pickup_note_zh : batch.pickup_note_en}
        </p>
      )}
    </section>
  );
}
