import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import { serviceClient } from "./supabase";
import { isAdminRequest } from "./admin-guard";

/**
 * 后台写接口的公共开头：验管理员、拿数据库、解析请求体。
 * 任何一步不过都直接给出可以原样返回的响应。
 */
export async function adminRequest<T extends z.ZodTypeAny>(
  req: Request, schema: T, allowed: () => Promise<boolean> = isAdminRequest
): Promise<{ db: SupabaseClient; body: z.infer<T> } | { error: NextResponse }> {
  if (!(await allowed())) {
    return { error: NextResponse.json({ error: "forbidden" }, { status: 403 }) };
  }
  const db = serviceClient();
  if (!db) {
    return {
      error: NextResponse.json(
        { error: "数据库未连接。填好 .env.local 里的 Supabase 变量后重试。" },
        { status: 503 }
      ),
    };
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return {
      error: NextResponse.json(
        { error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") },
        { status: 400 }
      ),
    };
  }
  return { db, body: parsed.data };
}

export const fail = (message: string, status = 500) =>
  NextResponse.json({ error: message }, { status });

/**
 * 后台删除的公共实现：验管理员 → 删 → 被订单引用时给一句人话。
 *
 * 开业前没有真实订单，可以直接删。一旦有订单引用了它，数据库的外键会拦住，
 * 这时退回到「下架」：删掉的话那些订单的明细就对不上了。
 */
export async function adminDelete(req: Request, table: string, what: string): Promise<NextResponse> {
  if (!(await isAdminRequest())) return fail("forbidden", 403);
  const db = serviceClient();
  if (!db) return fail("数据库未连接。填好 .env.local 里的 Supabase 变量后重试。", 503);

  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail("缺少 id", 400);

  const { data, error } = await db.from(table).delete().eq("id", id).select("id");
  if (error) {
    return error.code === "23503"
      ? fail(`已经有订单用到这个${what}，不能删除。可以改为下架，或者先清空测试订单再删。`, 409)
      : fail(error.message);
  }
  if (!data?.length) return fail(`${what}不存在`, 404);
  return NextResponse.json({ ok: true });
}

/** 英文名 → 可以放进 slug / SKU 的片段 */
export function slugify(text: string, max = 40): string {
  return text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, max) || "item";
}

/** 撞唯一索引时用来区分的短后缀 */
export function shortId(length = 4): string {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < length; i++) out += abc[Math.floor(Math.random() * abc.length)];
  return out;
}

/** 数据库列不存在：多半是迁移还没执行，给一句能照着做的提示而不是原始报错 */
export function explainDbError(message: string): string {
  // 按口味定价和混装是 015 加的，单独指出来，不然会去补跑早就执行过的 011
  if (/is_mix|mix_split|variant_flavour_prices/i.test(message)) {
    return "数据库结构还没更新，请先在 Supabase 执行 015_flavour_pricing_and_mix.sql。";
  }
  if (/column .* does not exist|could not find the .* column|schema cache/i.test(message)) {
    return "数据库结构还没更新，请先在 Supabase 执行 011_catalogue_admin.sql。";
  }
  return message;
}
