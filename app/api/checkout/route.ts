import { NextResponse, after } from "next/server";
import { getIsTeaser } from "@/lib/site-mode";
import { normalizeSiteUrl } from "@/lib/site";
import { z } from "zod";
import { stripe, stripeConfigured, INTEGRATION_ID } from "@/lib/stripe";
import { getCurrentBatch, getProducts, getFlavours, effectivePrice } from "@/lib/data";
import {
  createPendingOrder, validateOrder, releaseOrderHold, cancelOpenOrdersFor,
  OrderRejected, HOLD_MINUTES,
} from "@/lib/orders";
import { serviceClient } from "@/lib/supabase";
import { getSessionUser } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/supabase";
import { redeemCoupon, couponMessage } from "@/lib/coupons";
import { mixComponents, mixLabel, offeredFlavours, splitMix } from "@/lib/mix";
import type { MixPart } from "@/lib/types";
import { etransferVisibleTo, setupEtransferOrder } from "@/lib/etransfer-server";
import { sendEtransferInstructions } from "@/lib/email";
import { notifyNewOrder } from "@/lib/notify";
import { PICKUP_LATER } from "@/lib/pickup";

const Body = z.object({
  locale: z.enum(["zh", "en"]),
  batchId: z.string(),
  slotId: z.string(),
  contact: z.object({
    name: z.string().trim().min(1).max(60),
    phone: z.string().trim().min(6).max(30),
    email: z.string().trim().email(),
    giftMessage: z.string().trim().max(200).optional().nullable(),
  }),
  items: z.array(z.object({
    variantId: z.string(),
    quantity: z.number().int().positive().max(50),
    flavourId: z.string().nullable().optional(),
  })).min(1),
  couponCode: z.string().trim().min(1).max(40).optional().nullable(),
  // stripe = 信用卡/支付宝（Stripe 结账页）；etransfer = Interac e-Transfer
  paymentMethod: z.enum(["stripe", "etransfer"]).default("stripe"),
});

export async function POST(req: Request) {
  // 预热期还没开张，下单接口一律关闭
  if (await getIsTeaser()) return NextResponse.json({ error: "not_open_yet" }, { status: 404 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid request", detail: parsed.error.issues[0]?.message },
      { status: 400 }
    );
  }
  const { locale, batchId, items, contact, couponCode, paymentMethod } = parsed.data;
  // 选了「之后联系约时间」的单不挂时段，存 null，店主之后微信约
  const slotId = parsed.data.slotId === PICKUP_LATER ? null : parsed.data.slotId;

  // 下单必须登录：收据、取货提醒和订单历史都要绑到账户上。
  // 还没接 Supabase 时（演示模式）跳过这一步，否则本地没法走流程。
  const user = await getSessionUser();
  if (isConfigured && !user) {
    return NextResponse.json({ error: "login required", loginRequired: true }, { status: 401 });
  }

  // e-Transfer 还没对外开放时只有管理员能用（测试）。前端不显示，这里也要拦住直接调接口的
  if (paymentMethod === "etransfer") {
    const access = await etransferVisibleTo(user?.isAdmin ?? !isConfigured);
    if (!access.show) return NextResponse.json({ error: "payment method unavailable" }, { status: 403 });
  }

  // 先把这位顾客在本期还挂着的未付款单撤掉，再读库存。
  // 否则他自己上一次没付完的那单会占着名额，把这一次挤成「名额不足」
  if (user) {
    await cancelOpenOrdersFor(user.id, batchId)
      .catch((e) => console.error("[checkout] 撤销旧单失败", e));
  }

  const [batch, products, flavours] = await Promise.all([
    getCurrentBatch(), getProducts(), getFlavours(),
  ]);

  // 一行 = 规格 + 口味。同一个规格可以带不同口味出现多行
  const lines = items.map((it) => {
    const product = products.find((p) => p.variants.some((v) => v.id === it.variantId));
    const variant = product?.variants.find((v) => v.id === it.variantId);
    if (!product || !variant) return null;
    const flavour = it.flavourId ? flavours.find((f) => f.id === it.flavourId) ?? null : null;
    return {
      product, variant, quantity: it.quantity, flavourId: it.flavourId ?? null, flavour,
      mixSplit: null as MixPart[] | null,
    };
  });
  if (lines.some((l) => l === null)) {
    return NextResponse.json({ error: "unknown variant" }, { status: 400 });
  }
  const valid = lines as NonNullable<(typeof lines)[number]>[];
  const boxes = valid.reduce((n, l) => n + l.quantity, 0);

  const check = validateOrder(batch, batchId, slotId, boxes);
  if (!check.ok) {
    return NextResponse.json(
      { error: check.error, remaining: check.remaining },
      { status: check.status }
    );
  }

  // 能选的口味 = 这一期批次勾选的口味，和下单页同一个口径（lib/mix.ts）。
  // 浏览器传来的 id 不能直接信
  const offered = offeredFlavours(batch!, flavours);
  const allowed = new Set(offered.map((f) => f.id));
  const components = mixComponents(offered);
  for (const l of valid) {
    if (allowed.size > 0) {
      // 每一行都必须带口味，否则烘焙清单上不知道该烤哪种
      if (!(l.flavourId && allowed.has(l.flavourId))) {
        return NextResponse.json({ error: "unknown flavour" }, { status: 400 });
      }
      // 混装：按这一期的口味平分，配比随订单存下来，烘焙清单照它拆
      if (l.flavour?.is_mix) l.mixSplit = splitMix(l.variant.cookie_count, components);
    } else {
      // 口味库是空的：只按数量卖，不记口味
      l.flavourId = null; l.flavour = null;
    }
  }

  let created: Awaited<ReturnType<typeof createPendingOrder>>;
  try {
    created = await createPendingOrder({
      batch: batch!, slotId, lines: valid, contact, profileId: user?.id ?? null,
    });
  } catch (e) {
    if (e instanceof OrderRejected) {
      return NextResponse.json({ error: e.code, remaining: e.remaining }, { status: 409 });
    }
    console.error("[checkout] 建单失败", e);
    return NextResponse.json({ error: "order failed" }, { status: 500 });
  }
  const { orderNo, orderId, subtotal, expiresAt } = created;

  // 折扣一律服务端算。前端传来的金额只用于显示，不参与计价
  let discount = 0;
  if (couponCode && orderId) {
    const r = await redeemCoupon(couponCode, orderId, subtotal);
    if (!r.ok) {
      // 券不可用就整单退回，让顾客自己决定去掉券还是换一张，
      // 比默默按原价收钱强
      await releaseOrderHold(orderNo, "cancelled");
      return NextResponse.json(
        { error: "coupon_rejected", couponReason: r.reason, message: couponMessage(r.reason, locale) },
        { status: 409 }
      );
    }
    discount = r.discountCents;
  }
  const payable = Math.max(subtotal - discount, 0);

  // ---- Interac e-Transfer：定专属金额，发付款说明，跳到付款页 ----
  if (paymentMethod === "etransfer") {
    let et: Awaited<ReturnType<typeof setupEtransferOrder>>;
    try {
      et = await setupEtransferOrder({ orderId: orderId ?? "", payable, closesAt: batch!.closes_at, locale });
    } catch (e) {
      console.error("[checkout] e-Transfer 设置失败", orderNo, e);
      await releaseOrderHold(orderNo, "cancelled").catch(() => {});
      return NextResponse.json({ error: "payment unavailable" }, { status: 502 });
    }
    if (orderId) {
      after(async () => {
        await sendEtransferInstructions(orderId, locale).catch((e) => console.error("[etransfer] 说明邮件发送失败", e));
        await notifyNewOrder(orderId, "etransfer");
      });
    }
    return NextResponse.json({
      url: `/${locale}/etransfer/${orderNo}`, subtotal, discount, total: et.amount,
    });
  }

  // ---- Stripe 未接入：进模拟支付页，走同一套状态流转 ----
  if (!stripeConfigured) {
    return NextResponse.json({
      url: `/${locale}/pay/${orderNo}`, subtotal, discount, total: payable,
    });
  }

  // ---- Stripe 已接入 ----
  const s = stripe()!;
  const origin = normalizeSiteUrl(process.env.NEXT_PUBLIC_SITE_URL) ?? new URL(req.url).origin;

  // Stripe 要求 expires_at 至少比「它收到请求的那一刻」晚 30 分钟。
  // expiresAt 是建单前算的，中间隔着数据库写入和网络往返，直接用会卡在
  // 29:5x 被拒。取两者较晚的一个，留出余量。
  const stripeExpiresAt = Math.floor(
    Math.max(expiresAt.getTime(), Date.now() + (HOLD_MINUTES + 2) * 60_000) / 1000
  );

  let session;
  try {
    // 折扣用一次性 Stripe 券传过去。不改 line_items 单价：
    // 按比例摊到每行会产生分位舍入，和库里记的 total 对不上
    const stripeDiscounts = discount > 0
      ? [{ coupon: (await s.coupons.create({
            amount_off: discount, currency: "cad", duration: "once",
            name: locale === "zh" ? "优惠码" : "Discount",
          })).id }]
      : undefined;

    session = await s.checkout.sessions.create({
      mode: "payment",
      locale: locale === "zh" ? "zh" : "en",
      currency: "cad",
      customer_email: contact.email,
      // 到点由 Stripe 推送 checkout.session.expired，据此释放名额，不用 cron 轮询
      expires_at: stripeExpiresAt,
      line_items: valid.map((l) => ({
        quantity: l.quantity,
        price_data: {
          currency: "cad",
          unit_amount: effectivePrice(batch!, l.variant, l.flavourId),
          product_data: {
            // 结账页上要看得出每一行是什么口味
            name: (locale === "zh" ? l.variant.name_zh : l.variant.name_en)
              + (l.flavour ? ` · ${locale === "zh" ? l.flavour.name_zh : l.flavour.name_en}` : ""),
            description: l.mixSplit
              ? mixLabel(l.mixSplit, locale)
              : locale === "zh" ? `每盒 ${l.variant.cookie_count} 块` : `${l.variant.cookie_count} cookies`,
          },
        },
      })),
      discounts: stripeDiscounts,
      integration_identifier: INTEGRATION_ID,
      metadata: {
        order_no: orderNo, batch_id: batch!.id, slot_id: slotId ?? PICKUP_LATER, locale,
        coupon_code: couponCode ?? "", discount_cents: String(discount),
      },
      // 订单号也挂到 PaymentIntent 上，在 Stripe 后台的付款列表里能直接搜到
      payment_intent_data: { metadata: { order_no: orderNo }, description: `Cat Nap ${orderNo}` },
      success_url: `${origin}/${locale}/success?order=${orderNo}`,
      // 带上 cancelled，下单页据此立刻释放名额，而不是让它空占 30 分钟
      cancel_url: `${origin}/${locale}/order?cancelled=${orderNo}`,
    });
  } catch (e) {
    // Stripe 建单失败时订单已经落库、名额已经占住、券已经核销。
    // 不撤回的话顾客什么都没买到，名额和券却要白白锁 30 分钟
    console.error("[checkout] Stripe 建单失败", orderNo, e);
    await releaseOrderHold(orderNo, "cancelled").catch(() => {});
    return NextResponse.json({ error: "payment unavailable" }, { status: 502 });
  }

  const db = serviceClient();
  if (db && orderId) {
    // 名额真正的释放时机由 Stripe 的 session 过期决定，
    // 库里存它返回的实际值，倒计时才不会和现实对不上
    await db.from("orders").update({
      payment_ref: session.id,
      expires_at: new Date((session.expires_at ?? stripeExpiresAt) * 1000).toISOString(),
    }).eq("id", orderId);
    // 1 分钟后开始定时对账（见 /api/cron/reconcile）。迁移 014 没执行时这两列不存在，
    // 写入会失败，所以单独写一次，不影响上面两列
    const { error: recheckErr } = await db.from("orders").update({
      recheck_count: 0,
      next_recheck_at: new Date(Date.now() + 60_000).toISOString(),
    }).eq("id", orderId);
    if (recheckErr) console.warn("[checkout] 没能安排定时对账（是否已执行 014？）", recheckErr.message);
  }

  if (orderId) {
    after(async () => {
      // 记下下单语言（迁移 016 之前没有这一列，失败就算了）
      await db?.from("orders").update({ locale }).eq("id", orderId);
      await notifyNewOrder(orderId, "stripe");
    });
  }

  return NextResponse.json({
    url: session.url, holdMinutes: HOLD_MINUTES, subtotal, discount, total: payable,
  });
}
