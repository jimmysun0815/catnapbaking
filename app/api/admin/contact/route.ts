import { NextResponse } from "next/server";
import { z } from "zod";
import { adminRequest, explainDbError, fail } from "@/lib/admin-api";
import { getSessionUser } from "@/lib/supabase/server";

/** 改店里的微信号和二维码。留空等于不显示 */
const Body = z.object({
  wechat_id: z.string().trim().max(60).nullable(),
  wechat_qr_url: z.string().trim().max(600).nullable(),
});

export async function POST(req: Request) {
  const r = await adminRequest(req, Body);
  if ("error" in r) return r.error;
  const { db, body: b } = r;

  const user = await getSessionUser();
  const { error } = await db.from("site_settings").update({
    wechat_id: b.wechat_id || null,
    wechat_qr_url: b.wechat_qr_url || null,
    updated_by: user?.id ?? null,
    updated_at: new Date().toISOString(),
  }).eq("id", 1);
  if (error) {
    return fail(/column|schema cache/i.test(error.message)
      ? "数据库结构还没更新，请先在 Supabase 执行 012_wechat_contact.sql。"
      : explainDbError(error.message));
  }
  return NextResponse.json({ ok: true });
}
