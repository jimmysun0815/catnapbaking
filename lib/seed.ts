import type { Batch, Flavour, Order, Product } from "./types";
import { shopDateKey, shopParts, shopWallToDate } from "./time";

/**
 * 演示数据。没有配置 Supabase 时整站跑在这份数据上，
 * 这样公司注册、Stripe 开户之前就能看到并测试完整流程。
 */

/** 店铺当地时间的「今天 + dayOffset 天」的某个钟点 */
function at(dayOffset: number, hour: number, minute = 0): string {
  return shopWallToDate(shopDateKey(new Date()), dayOffset * 1440 + hour * 60 + minute).toISOString();
}

/** 离今天最近的下一个周五（今天是周五就算下周五），演示的取货日从这天起 */
const FRI = ((5 - shopParts(new Date()).weekday + 7) % 7) || 7;

export const FLAVOURS: Flavour[] = [
  {
    id: "f-classic",
    slug: "classic-chocolate-chip",
    image_url: "/brand/04.jpg",
    name_zh: "经典巧克力曲奇",
    name_en: "Classic Chocolate Chip",
    desc_zh: "比利时黑巧克力，海盐收尾。外缘脆，中心软。",
    desc_en: "Belgian dark chocolate, finished with sea salt. Crisp edges, soft centre.",
  },
  {
    id: "f-matcha",
    slug: "matcha-white-chocolate",
    image_url: null,
    name_zh: "抹茶白巧",
    name_en: "Matcha White Chocolate",
    desc_zh: "抹茶配白巧克力，中间一点果酱。",
    desc_en: "Matcha with white chocolate and a dab of jam.",
  },
  {
    // 混装：一盒里按这一期的其他口味平分
    id: "f-mix",
    slug: "mixed-box",
    image_url: null,
    name_zh: "混装",
    name_en: "Mixed Box",
    desc_zh: "两种口味各一半。",
    desc_en: "Half and half.",
    is_mix: true,
  },
];

export const PRODUCTS: Product[] = [
  {
    id: "p-cookie",
    slug: "cookies",
    name_zh: "手工曲奇",
    name_en: "Handmade Cookies",
    desc_zh: "新鲜现烤，小批量制作。",
    desc_en: "Baked fresh once a week, in small batches.",
    // 分口味：顾客在每个规格下按口味分别选几盒
    flavour_mode: "single",
    max_flavours_per_box: null,
    variants: [
      {
        id: "v-6",
        sku: "CN-BOX-6",
        name_zh: "6 个装",
        name_en: "Box of 6",
        cookie_count: 6,
        price_cents: 2600,
        sort_order: 1,
      },
      {
        id: "v-12",
        sku: "CN-GIFT-12",
        name_zh: "12 个礼盒",
        name_en: "Gift Box of 12",
        cookie_count: 12,
        price_cents: 4600,
        sort_order: 2,
        // 演示按口味定价：抹茶贵一点，混装介于两者之间
        flavour_prices: { "f-matcha": 5000, "f-mix": 4800 },
      },
    ],
  },
];

export const BATCHES: Batch[] = [
  {
    id: "b-current",
    name_zh: "本周批次 · 经典巧克力曲奇",
    name_en: "This Week's Drop · Classic Chocolate Chip",
    status: "open",
    opens_at: at(-1, 10),
    closes_at: at(1, 22),
    bake_date: null,
    capacity_boxes: 80,
    boxes_taken: 47,
    pickup_address: "Richmond, BC（下单后邮件告知具体地址）",
    pickup_note_zh: "取货时请报订单号。请在五天之内享用。",
    pickup_note_en: "Give your order number at pickup. Best enjoyed within 5 days.",
    slots: [
      // 周五按钟点分段，周六周日各一整天（顾客那边写「具体时间微信联系」）
      { id: "s-1", starts_at: at(FRI, 18), ends_at: at(FRI, 19), max_orders: 12, orders_taken: 12 },
      { id: "s-2", starts_at: at(FRI, 19), ends_at: at(FRI, 20), max_orders: 12, orders_taken: 7 },
      { id: "s-3", starts_at: at(FRI, 20), ends_at: at(FRI, 21), max_orders: 12, orders_taken: 3 },
      { id: "s-4", starts_at: at(FRI + 1, 10), ends_at: at(FRI + 1, 21), max_orders: 40, orders_taken: 0 },
      { id: "s-5", starts_at: at(FRI + 2, 10), ends_at: at(FRI + 2, 21), max_orders: 40, orders_taken: 0 },
    ],
    flavour_ids: ["f-classic", "f-matcha", "f-mix"],
    prices: {},
  },
  // 提前开的后面两期（演示「预订其他批次」）
  ...[1, 2].map((w): Batch => ({
    id: `b-next-${w}`,
    name_zh: `第 ${w + 1} 周批次 · 经典巧克力曲奇`,
    name_en: `Week +${w} Drop · Classic Chocolate Chip`,
    status: "open",
    opens_at: at(-1, 10),
    closes_at: at(1 + 7 * w, 22),
    bake_date: null,
    capacity_boxes: 80,
    boxes_taken: w === 1 ? 12 : 0,
    pickup_address: "Richmond, BC（下单后邮件告知具体地址）",
    pickup_note_zh: "取货时请报订单号。请在五天之内享用。",
    pickup_note_en: "Give your order number at pickup. Best enjoyed within 5 days.",
    slots: [
      { id: `s-${w}-1`, starts_at: at(FRI + 7 * w, 18), ends_at: at(FRI + 7 * w, 21), max_orders: 30, orders_taken: 0 },
      { id: `s-${w}-2`, starts_at: at(FRI + 7 * w + 1, 10), ends_at: at(FRI + 7 * w + 1, 21), max_orders: 40, orders_taken: 0 },
    ],
    flavour_ids: ["f-classic", "f-matcha", "f-mix"],
    prices: {},
  })),
];

/** 后台演示订单 */
export const ORDERS: Order[] = [
  {
    id: "o-1", order_no: "CN-2609-0042", batch_id: "b-current",
    status: "paid", channel: "web",
    contact_name: "林小姐", contact_phone: "604-555-0142", contact_email: "lin@example.com",
    slot_id: "s-1", subtotal_cents: 4600, total_cents: 4600, fee_cents: 163,
    payment_method: "card", gift_message: null,
    created_at: at(0, 11, 12), paid_at: at(0, 11, 13),
    items: [
      { variant_id: "v-12", flavour_id: "f-classic", quantity: 1, unit_price_cents: 4600, variant_name_zh: "12 个礼盒", variant_name_en: "Gift Box of 12", cookie_count: 12 },
      {
        variant_id: "v-12", flavour_id: "f-mix", quantity: 2, unit_price_cents: 4800, variant_name_zh: "12 个礼盒", variant_name_en: "Gift Box of 12", cookie_count: 12,
        flavours: { name_zh: "混装", name_en: "Mixed Box" },
        mix_split: [
          { flavour_id: "f-classic", name_zh: "经典巧克力曲奇", name_en: "Classic Chocolate Chip", count: 6 },
          { flavour_id: "f-matcha", name_zh: "抹茶白巧", name_en: "Matcha White Chocolate", count: 6 },
        ],
      },
    ],
  },
  {
    id: "o-2", order_no: "CN-2609-0041", batch_id: "b-current",
    status: "paid", channel: "wechat",
    contact_name: "Wang", contact_phone: "778-555-0199", contact_email: "wang@example.com",
    slot_id: "s-1", subtotal_cents: 5200, total_cents: 5200, fee_cents: 0,
    payment_method: "etransfer", gift_message: "生日快乐",
    created_at: at(0, 10, 40), paid_at: at(0, 10, 55),
    items: [{ variant_id: "v-6", flavour_id: "f-classic", quantity: 2, unit_price_cents: 2600, variant_name_zh: "6 个装", variant_name_en: "Box of 6", cookie_count: 6 }],
  },
  {
    id: "o-3", order_no: "CN-2609-0040", batch_id: "b-current",
    status: "paid", channel: "web",
    contact_name: "Chen", contact_phone: "604-555-0177", contact_email: "chen@example.com",
    slot_id: "s-2", subtotal_cents: 2600, total_cents: 2600, fee_cents: 105,
    payment_method: "wechat_pay", gift_message: null,
    created_at: at(0, 9, 5), paid_at: at(0, 9, 6),
    items: [{ variant_id: "v-6", flavour_id: "f-classic", quantity: 1, unit_price_cents: 2600, variant_name_zh: "6 个装", variant_name_en: "Box of 6", cookie_count: 6 }],
  },
  {
    id: "o-4", order_no: "CN-2609-0039", batch_id: "b-current",
    status: "paid", channel: "b2b",
    contact_name: "Pacific Realty", contact_phone: "604-555-0100", contact_email: "office@example.com",
    slot_id: "s-3", subtotal_cents: 46000, total_cents: 46000, fee_cents: 0,
    payment_method: "etransfer", gift_message: "客户答谢",
    created_at: at(-1, 16, 20), paid_at: at(-1, 17, 0),
    items: [{ variant_id: "v-12", flavour_id: "f-classic", quantity: 10, unit_price_cents: 4600, variant_name_zh: "12 个礼盒", variant_name_en: "Gift Box of 12", cookie_count: 12 }],
  },
  {
    id: "o-5", order_no: "CN-2609-0038", batch_id: "b-current",
    status: "pending", channel: "web",
    contact_name: "Zhao", contact_phone: "778-555-0123", contact_email: "zhao@example.com",
    slot_id: "s-2", subtotal_cents: 2600, total_cents: 2600, fee_cents: 0,
    payment_method: null, gift_message: null,
    created_at: at(0, 12, 30), paid_at: null,
    items: [{ variant_id: "v-6", flavour_id: "f-classic", quantity: 1, unit_price_cents: 2600, variant_name_zh: "6 个装", variant_name_en: "Box of 6", cookie_count: 6 }],
  },
];
