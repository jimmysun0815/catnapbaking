import { NextResponse } from "next/server";
import { z } from "zod";
import { adminRequest, explainDbError, fail } from "@/lib/admin-api";
import { getSessionUser } from "@/lib/supabase/server";

/** 改邮件发件人。地址留空 = 退回环境变量或默认值 */
const Body = z.object({
  name: z.string().trim().max(60).nullable(),
  address: z.union([z.string().trim().email().max(120), z.literal("")]).nullable(),
});

export async function POST(req: Request) {
  const r = await adminRequest(req, Body);
  if ("error" in r) return r.error;
  const { db, body: b } = r;

  const user = await getSessionUser();
  const { error } = await db.from("site_settings").update({
    email_from_name: b.name || null,
    email_from_address: b.address || null,
    updated_by: user?.id ?? null,
    updated_at: new Date().toISOString(),
  }).eq("id", 1);
  if (error) {
    return fail(/column|schema cache/i.test(error.message)
      ? "数据库结构还没更新，请先在 Supabase 执行 013_email_sender.sql。"
      : explainDbError(error.message));
  }
  return NextResponse.json({ ok: true });
}
