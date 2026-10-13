/**
 * 流量来源判定。
 *
 * 这个文件会被 middleware 引用，而 middleware 跑在 Edge runtime，
 * 所以只能用纯字符串逻辑，不能碰 Node API、不能读数据库。
 */

export type Channel =
  | "qr"        // 包装盒/卡片上的二维码
  | "search"    // 搜索引擎
  | "social"    // 社交平台
  | "paid"      // 投放
  | "referral"  // 别的网站链过来
  | "direct";   // 无 referrer：手输网址、书签、App 内跳转

export const CHANNEL_LABEL: Record<Channel, string> = {
  qr: "二维码",
  search: "搜索引擎",
  social: "社交平台",
  paid: "投放广告",
  referral: "外部链接",
  direct: "直接访问",
};

/** 判定顺序靠前的优先。同一域名可能既是搜索又是社交，先匹配到的算数 */
const SEARCH_HOSTS = [
  "google.", "bing.", "baidu.", "duckduckgo.", "yahoo.", "yandex.",
  "ecosia.", "brave.com", "sogou.", "so.com", "startpage.",
];

const SOCIAL_HOSTS = [
  "instagram.", "facebook.", "fb.", "xiaohongshu.", "xhslink.",
  "weixin.", "wechat.", "qq.com", "weibo.", "douyin.", "tiktok.",
  "twitter.", "x.com", "t.co", "reddit.", "pinterest.", "linkedin.",
  "youtube.", "youtu.be", "threads.",
];

/** 投放流量：这些 medium 一律算付费，不去猜具体平台 */
const PAID_MEDIUMS = ["cpc", "ppc", "paid", "paidsocial", "paid_social", "display", "banner"];

export type Touch = {
  channel: Channel;
  /** 具体来源：搜索引擎域名、二维码短码、utm_source 等 */
  source: string | null;
  qrCode: string | null;
};

export function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function matches(host: string, list: string[]): boolean {
  return list.some((h) => host === h.replace(/\.$/, "") || host.includes(h));
}

/**
 * 判定这一次访问的来源。
 *
 * 优先级：二维码 > UTM > referrer 推断 > 直接访问。
 * UTM 排在 referrer 前面，因为那是我们自己明确标注的，比猜准。
 */
export function classify(args: {
  qrCode?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  referrer?: string | null;
  /** 本站域名，用于识别站内跳转 */
  selfHost?: string | null;
}): Touch {
  const { qrCode, utmSource, utmMedium, referrer, selfHost } = args;

  if (qrCode) return { channel: "qr", source: qrCode, qrCode };

  const medium = utmMedium?.toLowerCase().trim();
  if (medium && PAID_MEDIUMS.includes(medium)) {
    return { channel: "paid", source: utmSource ?? medium, qrCode: null };
  }

  if (utmSource) {
    const s = utmSource.toLowerCase().trim();
    if (matches(s, SEARCH_HOSTS)) return { channel: "search", source: s, qrCode: null };
    if (matches(s, SOCIAL_HOSTS)) return { channel: "social", source: s, qrCode: null };
    return { channel: "referral", source: s, qrCode: null };
  }

  const host = hostOf(referrer);
  if (!host) return { channel: "direct", source: null, qrCode: null };

  // 站内跳转不算新来源，当成直接访问处理，避免把自己算成推荐来源
  if (selfHost && (host === selfHost || host.endsWith(`.${selfHost}`))) {
    return { channel: "direct", source: null, qrCode: null };
  }

  if (matches(host, SEARCH_HOSTS)) return { channel: "search", source: host, qrCode: null };
  if (matches(host, SOCIAL_HOSTS)) return { channel: "social", source: host, qrCode: null };
  return { channel: "referral", source: host, qrCode: null };
}

/**
 * 爬虫过滤。不滤的话统计数字基本是假的 —— 搜索引擎和各种扫描器
 * 的请求量常常盖过真实访客。
 */
const BOT_RE = /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview|headless|lighthouse|pingdom|uptime|curl|wget|python-requests|axios|postman|go-http|java\/|scrapy|semrush|ahrefs|mj12|dotbot|bytespider/i;

export function isBot(userAgent: string | null | undefined): boolean {
  if (!userAgent) return true;          // 没有 UA 的基本都不是真人浏览器
  return BOT_RE.test(userAgent);
}

/** cookie 名字集中一处，middleware 和接口两边不会写岔 */
export const COOKIE = {
  /** 访客标识，180 天 */
  session: "cn_sid",
  /** 首触归因，90 天。过了就重新算获客来源 */
  first: "cn_first",
  /** 本次来源，仅当次会话 */
  last: "cn_last",
  /** 有新东西要上报时由 middleware 置上，接口写完清掉 */
  pending: "cn_track",
} as const;

export const FIRST_TOUCH_DAYS = 90;
export const SESSION_DAYS = 180;

/** cookie 里存成紧凑字符串，避免 JSON 转义把 cookie 撑大 */
export function encodeTouch(t: Touch): string {
  return [t.channel, t.source ?? "", t.qrCode ?? ""].join("|");
}

export function decodeTouch(raw: string | undefined): Touch | null {
  if (!raw) return null;
  const [channel, source, qrCode] = raw.split("|");
  if (!channel) return null;
  return {
    channel: channel as Channel,
    source: source || null,
    qrCode: qrCode || null,
  };
}
