import { NextResponse } from "next/server";
import { z } from "zod";
import { serviceClient } from "@/lib/supabase";
import { isAdminRequest } from "@/lib/admin-guard";
import { getSessionUser } from "@/lib/supabase/server";

/**
 * 二维码管理。
 * 短码一旦印在盒子上就改不了，所以只允许改 target_path 和启停，
 * 不提供改码和删除 —— 删了等于让已经发出去的盒子扫出死链。
 */
const CreateBody = z.object({
  code: z.string().trim().min(1).max(24).regex(/^[a-zA-Z0-9-]+$/, "只能用字母、数字和连字符"),
  label: z.string().trim().min(1).max(60),
  targetPath: z.string().trim().min(1).max(200)
    .regex(/^\//, "必须以 / 开头，只能指向站内"),
  note: z.string().trim().max(200).nullable().optional(),
});

const PatchBody = z.object({
  id: z.string().uuid(),
  targetPath: z.string().trim().min(1).max(200).regex(/^\//, "必须以 / 开头").optional(),
  active: z.boolean().optional(),
  label: z.string().trim().min(1).max(60).optional(),
});

async function guard() {
  if (!(await isAdminRequest())) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (!serviceClient()) return NextResponse.json({ error: "数据库未连接" }, { status: 503 });
  return null;
}

export async function POST(req: Request) {
  const bad = await guard(); if (bad) return bad;
  const db = serviceClient()!;

  const parsed = CreateBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") },
      { status: 400 }
    );
  }
  const b = parsed.data;
  const user = await getSessionUser();

  const { data, error } = await db.from("qr_codes").insert({
    code: b.code.toLowerCase(),
    label: b.label,
    target_path: b.targetPath,
    note: b.note || null,
    created_by: user?.id ?? null,
  }).select("id, code").single();

  if (error) {
    if (error.code === "23505") return NextResponse.json({ error: "这个短码已存在" }, { status: 409 });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, qr: data });
}

export async function PATCH(req: Request) {
  const bad = await guard(); if (bad) return bad;
  const db = serviceClient()!;

  const parsed = PatchBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "请求有误" }, { status: 400 });
  const { id, targetPath, active, label } = parsed.data;

  const patch: Record<string, unknown> = {};
  if (targetPath !== undefined) patch.target_path = targetPath;
  if (active !== undefined) patch.active = active;
  if (label !== undefined) patch.label = label;
  if (!Object.keys(patch).length) {
    return NextResponse.json({ error: "没有要改的内容" }, { status: 400 });
  }

  const { error } = await db.from("qr_codes").update(patch).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
