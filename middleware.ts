import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { normalizeCouponCode } from "@/lib/coupon-code";
import { PROMO_COOKIE, PROMO_DAYS } from "@/lib/promo-link";
import {
  classify, encodeTouch, decodeTouch, isBot,
  COOKIE, FIRST_TOUCH_DAYS, SESSION_DAYS,
} from "@/lib/attribution";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/**
 * 刷新登录态。Supabase 的 token 会过期，
 * 不在这里续期的话，服务端组件随时可能读到「未登录」。
 */
export async function middleware(req: NextRequest) {
  let res = NextResponse.next({ request: req });

  // 归因只写 cookie，不查库 —— middleware 跑在每个请求上，
  // 加一次数据库往返会让全站慢下来。落库交给 /api/track，每会话一次。
  attachAttribution(req, res);
  attachPromo(req, res);

  if (!url || !publishableKey) return res;

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });

  // 必须调用，否则 token 不会续期
  await supabase.auth.getUser();
  // 续期 token 时 setAll 会重建 res，优惠码 cookie 再种一次，免得丢掉
  attachPromo(req, res);
  return res;
}

export const config = {
  matcher: [
    // 静态资源和图片不用过
    "/((?!_next/static|_next/image|favicon.ico|brand/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};

/**
 * 解析来源并写进 cookie。
 *
 * 首触只在没有记录时写，之后 90 天不覆盖 —— 顾客可能先扫码看一眼，
 * 过几天再搜索进来下单。只记末触的话功劳全算给搜索引擎，
 * 二维码看起来毫无用处，但没有那次扫码顾客根本不知道我们。
 */
function attachAttribution(req: NextRequest, res: NextResponse): void {
  if (isBot(req.headers.get("user-agent"))) return;

  const sp = req.nextUrl.searchParams;
  const cookies = req.cookies;

  const touch = classify({
    // /q/[code] 路由会先种下这个 cookie 再跳转，这里读到就说明是扫码来的
    qrCode: cookies.get(COOKIE.pending)?.value?.startsWith("qr:")
      ? cookies.get(COOKIE.pending)!.value.slice(3)
      : null,
    utmSource: sp.get("utm_source"),
    utmMedium: sp.get("utm_medium"),
    referrer: req.headers.get("referer"),
    selfHost: req.nextUrl.hostname.replace(/^www\./, ""),
  });

  const day = 86400;
  const base = { path: "/", sameSite: "lax" as const, httpOnly: true, secure: req.nextUrl.protocol === "https:" };

  let sid = cookies.get(COOKIE.session)?.value;
  let isNew = false;
  if (!sid) {
    sid = crypto.randomUUID();
    isNew = true;
    res.cookies.set(COOKIE.session, sid, { ...base, maxAge: SESSION_DAYS * day });
  }

  const prevFirst = decodeTouch(cookies.get(COOKIE.first)?.value);
  if (!prevFirst) {
    res.cookies.set(COOKIE.first, encodeTouch(touch), { ...base, maxAge: FIRST_TOUCH_DAYS * day });
  }

  const prevLast = decodeTouch(cookies.get(COOKIE.last)?.value);
  const lastChanged = !prevLast || prevLast.channel !== touch.channel || prevLast.source !== touch.source;

  // 直接访问很可能只是站内翻页，不该覆盖掉真实来源
  if (lastChanged && touch.channel !== "direct") {
    res.cookies.set(COOKIE.last, encodeTouch(touch), { ...base, maxAge: day });
  }

  // 只有新访客或来源变了才值得上报，避免每次翻页都写一次库
  if (isNew || !prevFirst || (lastChanged && touch.channel !== "direct")) {
    res.cookies.set(COOKIE.pending, "1", { ...base, httpOnly: false, maxAge: 600 });
  }
}

/**
 * 优惠码链接：任何页面带 ?code=XMAS20 进来，就把码记在 cookie 里。
 * 顾客可能先落在首页、逛一圈、登录完再回下单页，链接参数早就丢了，cookie 还在。
 * 这里只记下码，不查库；能不能用由下单页按数据库校验。
 */
function attachPromo(req: NextRequest, res: NextResponse): void {
  const raw = req.nextUrl.searchParams.get("code");
  if (!raw) return;
  const code = normalizeCouponCode(raw);
  if (!/^[A-Z0-9-]{1,40}$/.test(code)) return;
  res.cookies.set(PROMO_COOKIE, code, {
    path: "/", sameSite: "lax", httpOnly: true,
    secure: req.nextUrl.protocol === "https:", maxAge: PROMO_DAYS * 86400,
  });
}
