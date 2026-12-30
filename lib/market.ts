/**
 * 线下活动收银的规则。纯函数，收银页和服务端共用，两边算出来的钱一定一样。
 */

export const MARKET_METHODS = ["card_tap", "card_qr", "cash", "etransfer"] as const;
export type MarketMethod = (typeof MARKET_METHODS)[number];

export const MARKET_METHOD_LABEL: Record<MarketMethod, string> = {
  card_tap: "刷卡（碰卡）", card_qr: "刷卡（扫码）", cash: "现金", etransfer: "e-Transfer",
};

export type MarketSaleStatus = "pending" | "paid" | "void" | "refunded";

export type MarketEvent = {
  id: string;
  name: string;
  /** YYYY-MM-DD */
  event_date: string;
  location: string;
  unit_price_cents: number;
  bundle_qty: number | null;
  bundle_price_cents: number | null;
  donate_percent: number;
  donate_to: string;
  /** 带了几块，flavour_id -> 块数 */
  stock: Record<string, number>;
  closed: boolean;
};

export type MarketItem = { flavour_id: string; name: string; count: number };

export type MarketSale = {
  id: string;
  event_id: string;
  items: MarketItem[];
  cookies: number;
  total_cents: number;
  method: MarketMethod;
  status: MarketSaleStatus;
  note: string | null;
  created_at: string;
};

type Pricing = Pick<MarketEvent, "unit_price_cents" | "bundle_qty" | "bundle_price_cents">;

/** n 块多少钱：先凑组合价，零头按单块价。口味可以随便搭 */
export function marketTotal(p: Pricing, cookies: number): number {
  if (!p.bundle_qty || p.bundle_price_cents == null) return cookies * p.unit_price_cents;
  return Math.floor(cookies / p.bundle_qty) * p.bundle_price_cents
    + (cookies % p.bundle_qty) * p.unit_price_cents;
}

export type MarketSummary = {
  revenue: number;
  cookies: number;
  count: number;
  donation: number;
  byFlavour: Record<string, number>;
  byMethod: Record<MarketMethod, { cents: number; count: number }>;
};

/** 汇总。只算收到钱的：等待付款、已作废、已退款的都不算 */
export function marketSummary(event: Pick<MarketEvent, "donate_percent">, sales: MarketSale[]): MarketSummary {
  const s: MarketSummary = {
    revenue: 0, cookies: 0, count: 0, donation: 0, byFlavour: {},
    byMethod: {
      card_tap: { cents: 0, count: 0 }, card_qr: { cents: 0, count: 0 },
      cash: { cents: 0, count: 0 }, etransfer: { cents: 0, count: 0 },
    },
  };
  for (const x of sales) {
    if (x.status !== "paid") continue;
    s.revenue += x.total_cents;
    s.cookies += x.cookies;
    s.count += 1;
    s.byMethod[x.method].cents += x.total_cents;
    s.byMethod[x.method].count += 1;
    for (const i of x.items) s.byFlavour[i.flavour_id] = (s.byFlavour[i.flavour_id] ?? 0) + i.count;
  }
  s.donation = Math.round(s.revenue * event.donate_percent / 100);
  return s;
}
