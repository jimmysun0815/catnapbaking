import { NextResponse } from "next/server";
import { serverClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/safe-next";

/**
 * Google 登录完会跳回这里，带一个 code，换成会话写进 cookie。
 * Supabase 后台 Authentication → URL Configuration 的 Redirect URLs
 * 必须包含本站地址，否则跳转会被拒。
 */
export async function GET(req: Request) {
  const { searchParams, origin } = new URL(req.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? "/zh/account";
  const error = searchParams.get("error_description") ?? searchParams.get("error");

  // 出错时回到顾客原来的语言，并带着 next：重新登录后还能回到下单页
  const loc = next.startsWith("/en") ? "en" : "zh";
  const target = safeNext(next, `/${loc}/account`);
  const back = (msg: string) => NextResponse.redirect(
    `${origin}/${loc}/login?error=${encodeURIComponent(msg)}&next=${encodeURIComponent(target)}`
  );

  if (error) return back(error);
  if (!code) return back("missing_code");

  const sb = await serverClient();
  if (!sb) return back("not_configured");

  const { error: exchangeError } = await sb.auth.exchangeCodeForSession(code);
  if (exchangeError) return back(exchangeError.message);

  // 只允许跳回站内，防开放重定向
  return NextResponse.redirect(`${origin}${target}`);
}
