import { NextResponse } from "next/server";
import { z } from "zod";
import { cookies } from "next/headers";
import { serviceClient } from "@/lib/supabase";
import { COOKIE, decodeTouch, hostOf, isBot } from "@/lib/attribution";

export const dynamic = "force-dynamic";

/**
 * 访问上报。每个会话写一行，不是每次浏览写一行。
 *
 * middleware 只负责解析来源写 cookie（它跑在每个请求上，不能查库），
 * 落库在这里做，而且只在 cn_track 这个标记存在时才调用 ——
 * 翻页不会反复写。
 */
const Body = z.object({
  path: z.string().max(300).optional(),
  referrer: z.string().max(500).optional().nullable(),
  locale: z.string().max(8).optional().nullable(),
});

export async function POST(req: Request) {
  if (isBot(req.headers.get("user-agent"))) {
    return NextResponse.json({ ok: true, skipped: "bot" });
  }

  const jar = await cookies();
  const sid = jar.get(COOKIE.session)?.value;
  if (!sid) return NextResponse.json({ ok: true, skipped: "no_session" });

  const first = decodeTouch(jar.get(COOKIE.first)?.value);
  const last = decodeTouch(jar.get(COOKIE.last)?.value) ?? first;
  if (!first) return NextResponse.json({ ok: true, skipped: "no_touch" });

  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  const b = parsed.success ? parsed.data : {};

  const db = serviceClient();
  const res = NextResponse.json({ ok: true });
  // 不管写没写成，都把标记清掉，避免失败时客户端反复重试打爆接口
  res.cookies.set(COOKIE.pending, "", { path: "/", maxAge: 0 });
  if (!db) return res;

  const qrId = jar.get("cn_qr")?.value || null;
  const url = new URL(req.url);
  const sp = new URL(b.path ?? "/", url.origin).searchParams;

  // 先试插入；会话已存在时唯一索引会挡下来，转成只更新末触
  const { error } = await db.from("visits").insert({
    session_id: sid,
    first_channel: first.channel,
    first_source: first.source,
    first_qr_code_id: first.channel === "qr" ? qrId : null,
    last_channel: last!.channel,
    last_source: last!.source,
    last_qr_code_id: last!.channel === "qr" ? qrId : null,
    landing_path: b.path?.split("?")[0] ?? null,
    referrer_host: hostOf(b.referrer),
    utm_source: sp.get("utm_source"),
    utm_medium: sp.get("utm_medium"),
    utm_campaign: sp.get("utm_campaign"),
    locale: b.locale ?? null,
  });

  if (error?.code === "23505") {
    await db.from("visits").update({
      last_channel: last!.channel,
      last_source: last!.source,
      last_qr_code_id: last!.channel === "qr" ? qrId : null,
      last_at: new Date().toISOString(),
    }).eq("session_id", sid);
  }

  return res;
}
