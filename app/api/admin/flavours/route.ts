import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDelete, adminRequest, explainDbError, fail, shortId, slugify } from "@/lib/admin-api";

/**
 * 口味库的新增与修改。
 * 每期卖哪几个口味不在这里定，在建批次时勾选；这里只维护口味本身。
 * 可以删除；已经被订单引用的删不掉，接口会提示改为下架。
 */
const Fields = {
  name_zh: z.string().trim().min(1).max(60),
  name_en: z.string().trim().min(1).max(60),
  desc_zh: z.string().trim().max(300).nullable().optional(),
  desc_en: z.string().trim().max(300).nullable().optional(),
  image_url: z.string().trim().max(600).nullable().optional(),
  active: z.boolean(),
  sort_order: z.number().int().min(0).max(9999).optional(),
  /** 混装。不传就不动这一列：迁移 015 之前没有它，普通口味照常能存 */
  is_mix: z.boolean().optional(),
};

const CreateBody = z.object(Fields);
const UpdateBody = z.object({ id: z.string().uuid(), ...Fields });

const columns = (b: z.infer<typeof CreateBody>) => ({
  name_zh: b.name_zh, name_en: b.name_en,
  desc_zh: b.desc_zh || null, desc_en: b.desc_en || null,
  image_url: b.image_url || null, active: b.active,
  ...(b.is_mix !== undefined ? { is_mix: b.is_mix } : {}),
});

export async function POST(req: Request) {
  const r = await adminRequest(req, CreateBody);
  if ("error" in r) return r.error;
  const { db, body: b } = r;

  let sortOrder = b.sort_order;
  if (sortOrder == null) {
    const { data: last } = await db.from("flavours").select("sort_order")
      .order("sort_order", { ascending: false }).limit(1).maybeSingle();
    sortOrder = (last?.sort_order ?? 0) + 1;
  }

  const base = slugify(b.name_en);
  for (let attempt = 0; attempt < 5; attempt++) {
    const slug = attempt === 0 ? base : `${base}-${shortId()}`;
    const { data, error } = await db.from("flavours")
      .insert({ slug, ...columns(b), sort_order: sortOrder }).select("id").single();
    if (!error) return NextResponse.json({ ok: true, id: data.id });
    if (error.code !== "23505") return fail(explainDbError(error.message));
  }
  return fail("生成口味标识失败，请换一个英文名再试");
}

export async function PATCH(req: Request) {
  const r = await adminRequest(req, UpdateBody);
  if ("error" in r) return r.error;
  const { db, body: b } = r;

  const patch: Record<string, unknown> = columns(b);
  if (b.sort_order != null) patch.sort_order = b.sort_order;

  const { data, error } = await db.from("flavours").update(patch).eq("id", b.id).select("id");
  if (error) return fail(explainDbError(error.message));
  if (!data?.length) return fail("口味不存在", 404);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  return adminDelete(req, "flavours", "口味");
}
