import { NextResponse } from "next/server";
import { z } from "zod";
import { serviceClient } from "@/lib/supabase";
import { readAttribution } from "@/lib/attribution-server";

const Body = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  locale: z.enum(["zh", "en"]).default("zh"),
  source: z.string().trim().max(60).optional(),
  consentText: z.string().trim().min(1).max(400),
});

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_email" }, { status: 400 });
  }
  const { email, locale, source, consentText } = parsed.data;

  const db = serviceClient();
  if (!db) {
    // 线上必须报错：静默返回成功会让顾客看到「记下了」，而邮箱根本没存下来，
    // 且没有任何告警。宁可让顾客重试，也不能悄悄丢名单。
    if (process.env.NODE_ENV === "production") {
      console.error("[waitlist] 写入失败：缺少 SUPABASE_SECRET_KEY，候补邮箱未保存");
      return NextResponse.json({ error: "not_configured" }, { status: 500 });
    }
    // 本地没配库时放行，方便把流程走通
    return NextResponse.json({ ok: true, stored: false });
  }

  const { error } = await db.from("waitlist").insert({
    email, locale, source: source ?? null, consent_text: consentText,
    ...(await readAttribution()),
  });

  // 重复提交不算错误，对顾客来说就是「已经在名单里了」
  if (error && error.code !== "23505") {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, stored: true, already: error?.code === "23505" });
}
