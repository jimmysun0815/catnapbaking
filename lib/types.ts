export type Locale = "zh" | "en";

/** 混装里的一种口味和块数 */
export type MixPart = { flavour_id: string; name_zh: string; name_en: string; count: number };

export type FlavourMode = "none" | "single" | "mix";

export type Flavour = {
  id: string;
  slug: string;
  name_zh: string;
  name_en: string;
  desc_zh: string | null;
  desc_en: string | null;
  /** 没配图时回退到 CSS 画的曲奇图形 */
  image_url?: string | null;
  active?: boolean;
  sort_order?: number;
  /** 混装：一盒里按这一期勾选的其他口味平分。迁移 015 之前没有这一列，视为 false */
  is_mix?: boolean;
};

export type Variant = {
  id: string;
  sku: string;
  name_zh: string;
  name_en: string;
  cookie_count: number;
  price_cents: number;
  sort_order: number;
  /** 演示数据里没有这个字段，视为上架 */
  active?: boolean;
  product_id?: string;
  /** 促销价。null 表示没有促销。是否生效还要看起止时间，判断见 lib/pricing.ts */
  sale_price_cents?: number | null;
  sale_starts_at?: string | null;
  sale_ends_at?: string | null;
  /** 按口味定的常规价，flavour_id -> price_cents。没有的口味按 price_cents 卖 */
  flavour_prices?: Record<string, number>;
};

export type Product = {
  id: string;
  slug: string;
  name_zh: string;
  name_en: string;
  desc_zh: string | null;
  desc_en: string | null;
  flavour_mode: FlavourMode;
  max_flavours_per_box: number | null;
  image_url?: string | null;
  active?: boolean;
  sort_order?: number;
  variants: Variant[];
};

export type PickupSlot = {
  id: string;
  starts_at: string;
  ends_at: string;
  max_orders: number;
  /** 已付款的订单数。页面上「余几位 / 已约满」看这个 */
  orders_taken: number;
  /** 已付款 + 结账中的订单数。只用于超卖硬上限；演示数据里没有，视同 orders_taken */
  orders_held?: number;
};

export type Batch = {
  id: string;
  name_zh: string;
  name_en: string;
  status: "draft" | "open" | "closed" | "completed" | "cancelled";
  opens_at: string;
  closes_at: string;
  bake_date: string | null;
  capacity_boxes: number;
  /** 已付款的盒数。页面上的余量和「售罄」看这个 */
  boxes_taken: number;
  /** 已付款 + 结账中的盒数。只用于超卖硬上限；演示数据里没有，视同 boxes_taken */
  boxes_held?: number;
  pickup_address: string;
  pickup_note_zh: string | null;
  pickup_note_en: string | null;
  slots: PickupSlot[];
  flavour_ids: string[];
  /** 批次专属价，variant_id -> price_cents */
  prices: Record<string, number>;
};

export type OrderStatus =
  | "pending" | "paid" | "packed" | "picked_up"
  | "no_show" | "refunded" | "expired" | "cancelled";

export type OrderItem = {
  variant_id: string;
  flavour_id: string | null;
  quantity: number;
  unit_price_cents: number;
  variant_name_zh: string;
  variant_name_en: string;
  cookie_count: number;
  /** 混装那一盒里每种口味几块，下单时的快照。不是混装为 null */
  mix_split?: MixPart[] | null;
  /** 关联查出来的口味名。不分口味的商品为 null */
  flavours?: { name_zh: string; name_en: string } | null;
};

export type Order = {
  id: string;
  order_no: string;
  batch_id: string;
  status: OrderStatus;
  channel: "web" | "wechat" | "b2b" | "platform";
  contact_name: string;
  contact_phone: string;
  contact_email: string;
  slot_id: string | null;
  subtotal_cents: number;
  total_cents: number;
  fee_cents: number;
  payment_method: string | null;
  gift_message: string | null;
  /** 店主写的备注，取货核对时用。顾客看不到 */
  admin_note?: string | null;
  picked_up_at?: string | null;
  /** 未付款订单的名额锁定到期时间 */
  expires_at?: string | null;
  created_at: string;
  paid_at: string | null;
  items: OrderItem[];
};
