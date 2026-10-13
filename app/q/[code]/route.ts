import { NextResponse } from "next/server";
import { serviceClient } from "@/lib/supabase";
import { COOKIE, FIRST_TOUCH_DAYS, encodeTouch, isBot } from "@/lib/attribution";

export const dynamic = "force-dynamic";

/**
 * 包装盒上二维码的落点。
 *
 * 盒子印出去就改不了，所以码本身只是个短标识，指向哪个页面存在数据库里。
 * 换活动页、换落地页都只改数据，不用重印。
 *
 * 做三件事：记一次扫描 → 写归因 cookie → 302 跳转。
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ code: string }> }
) {
  const { code } = await params;
  const origin = new URL(req.url).origin;
  const bot = isBot(req.headers.get("user-agent"));

  const db = serviceClient();
  let target = "/zh";
  let ok = false;
  let qrId: string | null = null;

  if (db) {
    // 扫描计数在数据库函数里自增并加锁，并发扫同一个码不会丢数。
    // 爬虫（含聊天软件抓预览图）不计数，否则一条链接发到群里就被刷几十次
    if (bot) {
      const { data } = await db
        .from("qr_codes").select("target_path").eq("code", code).eq("active", true).maybeSingle();
      if (data) { ok = true; target = data.target_path; }
    } else {
      const { data } = await db.rpc("qr_scan", { p_code: code });
      const row = (data as { ok: boolean; target_path: string; qr_id: string }[] | null)?.[0];
      if (row?.ok) { ok = true; target = row.target_path; qrId = row.qr_id; }
    }
  }

  // 码不存在或已停用：不要报 404 —— 盒子已经发出去了，顾客扫到死链只会困惑。
  // 静默回首页，后台能从扫描数为零看出这个码有问题
  const dest = new URL(ok ? target : "/zh", origin);
  const res = NextResponse.redirect(dest, 302);

  if (ok && !bot) {
    const day = 86400;
    const base = {
      path: "/", sameSite: "lax" as const, httpOnly: true,
      secure: dest.protocol === "https:",
    };
    const touch = encodeTouch({ channel: "qr", source: code.toLowerCase(), qrCode: code.toLowerCase() });

    // 首触只在空的时候写，已经有记录就不覆盖
    if (!req.headers.get("cookie")?.includes(`${COOKIE.first}=`)) {
      res.cookies.set(COOKIE.first, touch, { ...base, maxAge: FIRST_TOUCH_DAYS * day });
    }
    res.cookies.set(COOKIE.last, touch, { ...base, maxAge: day });
    res.cookies.set(COOKIE.pending, "1", { ...base, httpOnly: false, maxAge: 600 });
    if (qrId) res.cookies.set("cn_qr", qrId, { ...base, maxAge: FIRST_TOUCH_DAYS * day });
  }

  return res;
}
