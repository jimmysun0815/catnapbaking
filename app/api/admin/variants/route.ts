import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDelete, adminRequest, explainDbError, fail, shortId, slugify } from "@/lib/admin-api";
import { getSessionUser } from "@/lib/supabase/server";
import { shopWallToDate } from "@/lib/time";

/**
 * 规格的新增与修改，含价格和促销。
 *
 * 价格只改 variants 上的字段，不碰历史订单——订单存的是下单时的价格快照，
 * 所以改价、做促销都不会污染历史报表。常规价和促销价的每次变动各写一条审计。
 *
 * 规格可以删除；已经被订单引用的删不掉，接口会提示改为下架。
 */
const Sale = z.object({
  price_cents: z.number().int().min(0).max(1_000_000),
  // 后台填的是店铺当地时间（datetime-local 的值），留空表示不限
  starts_at: z.string().trim().max(40).nullable().optional(),
  ends_at: z.string().trim().max(40).nullable().optional(),
}).nullable();

const Fields = {
  name_zh: z.string().trim().min(1).max(80),
  name_en: z.string().trim().min(1).max(80),
  cookie_count: z.number().int().min(1).max(200),
  price_cents: z.number().int().min(0).max(1_000_000),
  active: z.boolean(),
  sort_order: z.number().int().min(0).max(9999).optional(),
  /** null = 取消促销；不传 = 不动促销 */
  sale: Sale.optional(),
  /**
   * 按口味定的常规价，只传改了的口味：数字 = 设这个价，null = 取消（回到规格常规价）。
   * 不传 = 不动
   */
  flavour_prices: z.record(z.string().uuid(), z.number().int().min(0).max(1_000_000).nullable()).optional(),
};

const CreateBody = z.object({ product_id: z.string().uuid(), ...Fields });
const UpdateBody = z.object({ id: z.string().uuid(), ...Fields });

type SaleInput = z.infer<typeof Sale>;
type Db = Extract<Awaited<ReturnType<typeof adminRequest>>, { db: unknown }>["db"];

/**
 * 写入按口味定的价，并各记一条审计。返回给人看的错误，没有错误返回 null。
 * 迁移 015 没执行时表不存在，这里会报错，但规格本身已经存好了
 */
async function saveFlavourPrices(
  db: Db, variantId: string, regularCents: number,
  changes: Record<string, number | null>, before: Record<string, number>,
): Promise<string | null> {
  const ids = Object.keys(changes);
  if (!ids.length) return null;

  const set = ids.filter((id) => changes[id] != null)
    .map((id) => ({ variant_id: variantId, flavour_id: id, price_cents: changes[id]!, updated_at: new Date().toISOString() }));
  const clear = ids.filter((id) => changes[id] == null);

  if (set.length) {
    const { error } = await db.from("variant_flavour_prices").upsert(set);
    if (error) return explainDbError(error.message);
  }
  if (clear.length) {
    const { error } = await db.from("variant_flavour_prices")
      .delete().eq("variant_id", variantId).in("flavour_id", clear);
    if (error) return explainDbError(error.message);
  }

  const { data: names } = await db.from("flavours").select("id, name_zh").in("id", ids);
  const user = await getSessionUser();
  const audits = ids
    .map((id) => ({
      variant_id: variantId, kind: "flavour",
      // 没有单独定价时，这个口味就是按规格常规价卖的
      old_price_cents: before[id] ?? regularCents,
      new_price_cents: changes[id] ?? regularCents,
      changed_by: user?.id ?? null,
      note: `口味：${names?.find((n) => n.id === id)?.name_zh ?? id}`,
    }))
    .filter((a) => a.old_price_cents !== a.new_price_cents);
  if (audits.length) {
    const { error } = await db.from("price_changes").insert(audits);
    if (error) return `口味价格已生效，但审计记录写入失败：${explainDbError(error.message)}`;
  }
  return null;
}

/** 把促销输入变成三列的值，顺便校验。出错返回一句给人看的话 */
function saleColumns(sale: SaleInput, regularCents: number):
  { cols: Record<string, unknown> } | { message: string } {
  if (sale === null) {
    return { cols: { sale_price_cents: null, sale_starts_at: null, sale_ends_at: null } };
  }
  if (sale.price_cents >= regularCents) return { message: "促销价必须低于常规价" };

  const starts = sale.starts_at ? shopWallToDate(sale.starts_at) : null;
  const ends = sale.ends_at ? shopWallToDate(sale.ends_at) : null;
  if ((starts && Number.isNaN(starts.getTime())) || (ends && Number.isNaN(ends.getTime()))) {
    return { message: "促销起止时间格式不对" };
  }
  if (starts && ends && ends <= starts) return { message: "促销结束时间必须晚于开始时间" };

  return {
    cols: {
      sale_price_cents: sale.price_cents,
      sale_starts_at: starts?.toISOString() ?? null,
      sale_ends_at: ends?.toISOString() ?? null,
    },
  };
}

export async function POST(req: Request) {
  const r = await adminRequest(req, CreateBody);
  if ("error" in r) return r.error;
  const { db, body: b } = r;

  let saleCols: Record<string, unknown> = {};
  if (b.sale) {
    const s = saleColumns(b.sale, b.price_cents);
    if ("message" in s) return fail(s.message, 400);
    saleCols = s.cols;
  }

  // 排在同商品现有规格的最后
  let sortOrder = b.sort_order;
  if (sortOrder == null) {
    const { data: last } = await db.from("variants").select("sort_order")
      .eq("product_id", b.product_id).order("sort_order", { ascending: false }).limit(1).maybeSingle();
    sortOrder = (last?.sort_order ?? 0) + 1;
  }

  // SKU 自动生成：它是订单和报表的关联键，不让手填、之后也不可改
  const base = `CN-${slugify(b.name_en, 24).toUpperCase()}-${b.cookie_count}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const sku = attempt === 0 ? base : `${base}-${shortId(3).toUpperCase()}`;
    const { data, error } = await db.from("variants").insert({
      product_id: b.product_id, sku,
      name_zh: b.name_zh, name_en: b.name_en,
      cookie_count: b.cookie_count, price_cents: b.price_cents,
      active: b.active, sort_order: sortOrder, ...saleCols,
    }).select("id, sku").single();
    if (!error) {
      const warn = b.flavour_prices
        ? await saveFlavourPrices(db, data.id, b.price_cents, b.flavour_prices, {})
        : null;
      return NextResponse.json({ ok: true, id: data.id, sku: data.sku, ...(warn ? { warning: `规格已新增。${warn}` } : {}) });
    }
    if (error.code !== "23505") return fail(explainDbError(error.message));
  }
  return fail("生成 SKU 失败，请换一个英文名再试");
}

export async function PATCH(req: Request) {
  const r = await adminRequest(req, UpdateBody);
  if ("error" in r) return r.error;
  const { db, body: b } = r;

  // 先读旧值，用于审计和「有没有真的改」的判断
  const { data: before, error: readErr } = await db
    .from("variants").select("*").eq("id", b.id).maybeSingle();
  if (readErr) return fail(readErr.message);
  if (!before) return fail("规格不存在", 404);

  const patch: Record<string, unknown> = {
    name_zh: b.name_zh, name_en: b.name_en,
    cookie_count: b.cookie_count, price_cents: b.price_cents, active: b.active,
  };
  if (b.sort_order != null) patch.sort_order = b.sort_order;

  if (b.sale !== undefined) {
    const s = saleColumns(b.sale, b.price_cents);
    if ("message" in s) return fail(s.message, 400);
    Object.assign(patch, s.cols);
  } else if (before.sale_price_cents != null && before.sale_price_cents >= b.price_cents) {
    // 常规价降到了促销价以下，原来的促销已经没有意义
    return fail("常规价不能低于或等于当前的促销价，请先调整或取消促销", 400);
  }

  const { error: updErr } = await db.from("variants").update(patch).eq("id", b.id);
  if (updErr) return fail(explainDbError(updErr.message));

  // 按口味的价格
  let flavourWarn: string | null = null;
  if (b.flavour_prices) {
    const { data: existing } = await db.from("variant_flavour_prices")
      .select("flavour_id, price_cents").eq("variant_id", b.id);
    const prev = Object.fromEntries((existing ?? []).map((r) => [r.flavour_id, r.price_cents]));
    flavourWarn = await saveFlavourPrices(db, b.id, b.price_cents, b.flavour_prices, prev);
  }

  // 审计：常规价和促销价分开记
  const audits: Record<string, unknown>[] = [];
  const user = await getSessionUser();
  if (before.price_cents !== b.price_cents) {
    audits.push({
      variant_id: b.id, kind: "regular",
      old_price_cents: before.price_cents, new_price_cents: b.price_cents,
      changed_by: user?.id ?? null,
    });
  }
  if (b.sale !== undefined) {
    const oldSale = (before.sale_price_cents ?? null) as number | null;
    const newSale = b.sale?.price_cents ?? null;
    if (oldSale !== newSale) {
      audits.push({
        variant_id: b.id, kind: "sale",
        // 没有促销时记常规价，这样「开始促销 / 取消促销」都能读出前后差多少
        old_price_cents: oldSale ?? before.price_cents,
        new_price_cents: newSale ?? b.price_cents,
        changed_by: user?.id ?? null,
        note: newSale == null ? "取消促销" : oldSale == null ? "开始促销" : "调整促销价",
      });
    }
  }

  if (audits.length) {
    const { error: auditErr } = await db.from("price_changes").insert(audits);
    // 审计写失败不回滚改价，但要让调用方知道，否则会以为留了痕迹
    if (auditErr) {
      return NextResponse.json({
        ok: true, audited: false,
        warning: `改价已生效，但审计记录写入失败：${explainDbError(auditErr.message)}`,
      });
    }
  }

  if (flavourWarn) return NextResponse.json({ ok: true, warning: `规格已保存。${flavourWarn}` });
  return NextResponse.json({ ok: true, audited: audits.length > 0 });
}

export async function DELETE(req: Request) {
  return adminDelete(req, "variants", "规格");
}
