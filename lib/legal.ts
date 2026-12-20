/**
 * 隐私政策和服务条款的正文。中英文放在一起，改一边的时候顺手对照另一边。
 * 改了内容记得同时改 UPDATED。
 *
 * 这是按我们实际的经营方式整理的通用文本，不是法律意见。
 */
import type { Locale } from "./types";
import { CONTACT_EMAIL } from "./contact-email";

export const UPDATED: Record<Locale, string> = {
  zh: "2026 年 12 月 2 日",
  en: "December 2, 2026",
};

export const COMPANY = {
  name: "Cat Nap Baking Ltd.",
  brand: { zh: "不太甜研究所", en: "Cat Nap Baking" },
  address: "7771 Westminster Hwy, Richmond, BC V6X 1A4, Canada",
  email: CONTACT_EMAIL,
};

/** 一节：标题 + 若干段落；段落以「· 」开头的会排成列表 */
export type LegalSection = { h: string; p: string[] };
export type LegalDoc = { title: string; eyebrow: string; intro: string; sections: LegalSection[] };

// ---------------------------------------------------------------- 隐私政策

const privacyZh: LegalDoc = {
  title: "隐私政策",
  eyebrow: "隐私政策",
  intro:
    "不太甜研究所（Cat Nap Baking Ltd.，以下简称「我们」）重视你的个人信息。本政策说明我们在你使用 catnapbaking.com 下单时收集哪些信息、如何使用和保护这些信息，以及你可以怎样查看、更正或删除它们。我们依照加拿大不列颠哥伦比亚省《个人信息保护法》（PIPA）处理个人信息。",
  sections: [
    {
      h: "我们收集哪些信息",
      p: [
        "· 账户信息：你登录时使用的邮箱。使用 Google 登录时，我们还会从 Google 获得你的姓名。",
        "· 订单信息：取货联系人的姓名、手机号码和邮箱，所购商品、口味和数量，取货时段，礼品留言（如有），以及订单金额和状态。",
        "· 付款信息：付款由 Stripe 处理。我们不会收到也不会保存你的完整银行卡号。我们只保存付款方式的类型（例如信用卡或支付宝）、付款状态和 Stripe 提供的付款编号。",
        "· 订阅信息：如果你订阅了开业或新品通知，我们会保存你的邮箱以及你同意接收的时间。",
        "· 网站使用信息：我们使用必要的 Cookie 保持你的登录状态；在你的浏览器中暂存未完成的购物车，方便你登录后继续下单；并记录你是从哪个渠道来到网站的（例如扫码、搜索或社交媒体），用于了解宣传效果。我们不使用第三方广告追踪。",
      ],
    },
    {
      h: "我们如何使用这些信息",
      p: [
        "· 处理和履行你的订单，包括安排取货、核对取货人；",
        "· 发送订单确认、取货提醒等与订单相关的邮件；",
        "· 回复你的咨询，处理取消、退款等售后事宜；",
        "· 依法保存交易记录，用于会计和税务；",
        "· 在你明确同意的前提下，发送开业、新品等营销邮件；",
        "· 以汇总的方式了解网站的访问来源，改进我们的服务。",
        "我们只在上述目的范围内使用你的信息。",
      ],
    },
    {
      h: "我们与谁共享信息",
      p: [
        "我们不会出售或出租你的个人信息。为了经营网站和处理订单，我们会把必要的信息交给以下服务商，由它们代我们处理：",
        "· Stripe：处理付款；",
        "· Supabase：存储账户和订单数据、提供登录服务；",
        "· Vercel：托管网站；",
        "· Resend：发送邮件；",
        "· Google：仅在你选择用 Google 账号登录时。",
        "这些服务商只能为向我们提供服务而使用你的信息。除此之外，只有在法律要求时，我们才会披露你的信息。",
      ],
    },
    {
      h: "信息存放在哪里",
      p: [
        "上述服务商可能在加拿大境外（包括美国）存储和处理数据。存放在境外的信息可能受当地法律约束，当地政府机构可能依法要求获取。",
      ],
    },
    {
      h: "保存多久",
      p: [
        "· 订单和交易记录：按加拿大税务要求，至少保存六年；",
        "· 账户信息：在你的账户存续期间保存，你可以随时要求删除；",
        "· 营销邮件的订阅信息：保存到你退订为止。",
      ],
    },
    {
      h: "营销邮件",
      p: [
        "我们只在你明确同意后才发送营销邮件，符合加拿大反垃圾邮件法（CASL）。每封营销邮件都附有退订链接，你可以随时退订。订单确认、取货提醒等与订单直接相关的邮件不属于营销邮件，即使退订也会照常发送。",
      ],
    },
    {
      h: "你的权利",
      p: [
        "你可以要求查看我们保存的你的个人信息，要求更正不准确的信息，撤回营销邮件的同意，或要求删除你的账户和信息。法律要求我们保存的交易记录除外。",
        `请发邮件至 ${COMPANY.email} 提出请求。我们会在 30 天内回复。`,
      ],
    },
    {
      h: "信息安全",
      p: [
        "我们采取合理的技术和管理措施保护你的信息，包括加密传输、访问权限控制，以及不保存完整的银行卡信息。但任何网络传输和存储方式都无法保证绝对安全。",
      ],
    },
    {
      h: "政策更新",
      p: [
        "我们可能会不时更新本政策，更新后会在本页面注明最新日期。重大变更会在网站上提示。",
      ],
    },
    {
      h: "联系我们",
      p: [
        `${COMPANY.name}（不太甜研究所）`,
        COMPANY.address,
        `邮箱：${COMPANY.email}`,
      ],
    },
  ],
};

const privacyEn: LegalDoc = {
  title: "Privacy Policy",
  eyebrow: "privacy",
  intro:
    "Cat Nap Baking Ltd. (“Cat Nap”, “we”, “us”) cares about your personal information. This policy explains what we collect when you order through catnapbaking.com, how we use and protect it, and how you can access, correct or delete it. We handle personal information in accordance with British Columbia’s Personal Information Protection Act (PIPA).",
  sections: [
    {
      h: "What we collect",
      p: [
        "· Account information: the email address you sign in with. If you sign in with Google, we also receive your name from Google.",
        "· Order information: the pickup contact’s name, phone number and email; the items, flavours and quantities you order; your pickup time; any gift message; and the order total and status.",
        "· Payment information: payments are processed by Stripe. We never receive or store your full card number. We keep only the payment method type (for example, card or Alipay), the payment status and Stripe’s payment reference.",
        "· Updates: if you sign up for opening or product news, we keep your email address and when you gave consent.",
        "· Website usage: we use essential cookies to keep you signed in, store an unfinished cart in your browser so you can pick up where you left off after signing in, and record how you arrived at the site (for example, a QR code, search or social media) to understand which promotions work. We do not use third-party advertising trackers.",
      ],
    },
    {
      h: "How we use it",
      p: [
        "· To process and fulfil your order, including arranging pickup and confirming who is collecting it;",
        "· To send order confirmations, pickup reminders and other order-related emails;",
        "· To answer your questions and handle cancellations and refunds;",
        "· To keep transaction records as required for accounting and tax purposes;",
        "· With your express consent, to send marketing emails about openings and new products;",
        "· To understand, in aggregate, where our visitors come from and improve our service.",
        "We use your information only for these purposes.",
      ],
    },
    {
      h: "Who we share it with",
      p: [
        "We do not sell or rent your personal information. To run the site and process orders, we share what is necessary with the following service providers, who process it on our behalf:",
        "· Stripe, for payments;",
        "· Supabase, for account and order data and sign-in;",
        "· Vercel, for website hosting;",
        "· Resend, for sending email;",
        "· Google, only if you choose to sign in with your Google account.",
        "These providers may use your information only to provide services to us. Otherwise, we disclose your information only where required by law.",
      ],
    },
    {
      h: "Where it is stored",
      p: [
        "These providers may store and process data outside Canada, including in the United States. Information stored outside Canada may be subject to the laws of that country and may be accessible to its authorities under those laws.",
      ],
    },
    {
      h: "How long we keep it",
      p: [
        "· Order and transaction records: at least six years, as required by Canadian tax rules;",
        "· Account information: for as long as your account exists — you can ask us to delete it at any time;",
        "· Marketing subscriptions: until you unsubscribe.",
      ],
    },
    {
      h: "Marketing emails",
      p: [
        "We send marketing emails only with your express consent, in line with Canada’s Anti-Spam Legislation (CASL). Every marketing email includes an unsubscribe link. Order confirmations, pickup reminders and other emails about your orders are not marketing and are sent even if you unsubscribe.",
      ],
    },
    {
      h: "Your rights",
      p: [
        "You may ask to see the personal information we hold about you, ask us to correct anything inaccurate, withdraw consent to marketing, or ask us to delete your account and information, except transaction records we are required by law to keep.",
        `Email ${COMPANY.email} to make a request. We will respond within 30 days.`,
      ],
    },
    {
      h: "Security",
      p: [
        "We use reasonable technical and organizational safeguards, including encrypted connections, access controls and not storing full card details. No method of transmission or storage is completely secure.",
      ],
    },
    {
      h: "Changes",
      p: [
        "We may update this policy from time to time. The date at the top of this page shows when it was last updated. We will note significant changes on the site.",
      ],
    },
    {
      h: "Contact us",
      p: [
        COMPANY.name,
        COMPANY.address,
        `Email: ${COMPANY.email}`,
      ],
    },
  ],
};

// ---------------------------------------------------------------- 服务条款

const termsZh: LegalDoc = {
  title: "服务条款",
  eyebrow: "服务条款",
  intro:
    "欢迎光临不太甜研究所。本条款适用于你通过 catnapbaking.com 向 Cat Nap Baking Ltd.（以下简称「我们」）下单购买。下单即表示你同意本条款，请在下单前仔细阅读。",
  sections: [
    {
      h: "预订方式",
      p: [
        "我们按周小批量手工烘焙。每一期在网站上开放预订，截单时间以下单页显示为准（通常为周五中午 12 点，温哥华时间）。每期数量有限，售完即止。",
        "我们只提供到店自取，不提供配送。具体取货地址会在确认邮件中告知。",
        "下单需要登录，请确保填写的取货人姓名、手机和邮箱准确，以便我们联系你。",
      ],
    },
    {
      h: "价格与付款",
      p: [
        "所有价格以加元（CAD）计价。6 个及以上整盒销售的烘焙食品适用 GST 零税率。",
        "付款在结账时通过 Stripe 完成，支持信用卡和支付宝。付款成功并收到确认邮件后，订单即成立。",
        "结账时会为你保留名额 30 分钟，期间未完成付款，名额会自动释放。",
        "优惠码每单限用一张，不能兑换现金，以优惠码的使用条件为准。",
      ],
    },
    {
      h: "数量与名额",
      p: [
        "每期数量有限。由于多位顾客可能同时结账，个别情况下已付款的订单数可能略超出当期计划产量。遇到这种情况，我们会尽力为所有已付款的订单做出来；如确实无法完成，我们会联系你并全额退款。",
      ],
    },
    {
      h: "取消与退款",
      p: [
        "· 当期截单前，你可以联系我们取消订单，全额退款。",
        "· 截单后，我们会按订单备料烘焙，订单不能取消，也不予退款。",
        "· 如因我们的原因无法完成你的订单（例如当期取消或无法烘焙），我们会全额退款。",
        "退款会原路退回你的付款账户，到账时间取决于银行或支付宝，一般为 5 至 10 个工作日。",
      ],
    },
    {
      h: "取货",
      p: [
        "请在你选择的取货时段前来，取货时报订单号即可。可以请他人代取，告知订单号即可。",
        "如未能按时取货，订单会从原定取货日起保留两天。请在这两天内通过微信或邮件联系我们另约时间。超过两天未取，订单作废，不予退款。",
      ],
    },
    {
      h: "食品与过敏原",
      p: [
        "所有产品均为手工制作，每款的过敏原会在包装上标注。我们的厨房会同时处理多种原料，无法保证产品完全不含微量过敏原。如有严重过敏，请在下单前联系我们。",
        "请在收到后七天之内享用。",
      ],
    },
    {
      h: "责任限制",
      p: [
        "在法律允许的最大范围内，我们对任何一笔订单承担的责任不超过该订单的实付金额。本条款不影响你依法享有的消费者权利。",
      ],
    },
    {
      h: "适用法律",
      p: [
        "本条款受加拿大不列颠哥伦比亚省法律及适用的加拿大联邦法律管辖。",
      ],
    },
    {
      h: "条款更新",
      p: [
        "我们可能会不时更新本条款，更新后会在本页面注明最新日期。你在更新前下的订单，适用下单时的条款。",
      ],
    },
    {
      h: "联系我们",
      p: [
        `${COMPANY.name}（不太甜研究所）`,
        COMPANY.address,
        `邮箱：${COMPANY.email}`,
      ],
    },
  ],
};

const termsEn: LegalDoc = {
  title: "Terms of Service",
  eyebrow: "terms",
  intro:
    "Welcome to Cat Nap Baking. These terms apply when you order from Cat Nap Baking Ltd. (“we”, “us”) through catnapbaking.com. By placing an order you agree to these terms, so please read them before you order.",
  sections: [
    {
      h: "How ordering works",
      p: [
        "We bake by hand in small weekly batches. Each batch opens for pre-order on the site and closes at the time shown on the order page (usually Friday at 12:00 noon, Vancouver time). Quantities are limited and each batch closes when it sells out.",
        "Orders are for pickup only; we do not deliver. The pickup address is included in your confirmation email.",
        "You need to sign in to order. Please make sure the pickup contact’s name, phone number and email are correct so we can reach you.",
      ],
    },
    {
      h: "Prices and payment",
      p: [
        "All prices are in Canadian dollars (CAD). Baked goods sold in boxes of six or more are zero-rated for GST.",
        "You pay at checkout through Stripe, by card or Alipay. Your order is confirmed once payment succeeds and you receive a confirmation email.",
        "Your spot is held for 30 minutes while you check out. If payment isn’t completed in that time, the spot is released.",
        "Promo codes are limited to one per order, have no cash value and are subject to their own conditions.",
      ],
    },
    {
      h: "Quantities",
      p: [
        "Each batch is limited. Because several customers may check out at the same moment, paid orders can occasionally slightly exceed a batch’s planned quantity. When that happens we will do our best to bake every paid order; if we truly cannot, we will contact you and refund you in full.",
      ],
    },
    {
      h: "Cancellations and refunds",
      p: [
        "· Before the batch closes, you can contact us to cancel for a full refund.",
        "· After the batch closes, we buy ingredients and bake to order, so orders can’t be cancelled or refunded.",
        "· If we can’t fulfil your order for reasons on our side (for example, a batch is cancelled), we will refund you in full.",
        "Refunds go back to your original payment method. Timing depends on your bank or Alipay, usually 5 to 10 business days.",
      ],
    },
    {
      h: "Pickup",
      p: [
        "Please come during the pickup time you chose and give your order number. Someone else can pick up for you with the order number.",
        "If you miss your pickup, we hold your order for two days from the scheduled pickup date. Contact us on WeChat or by email within those two days to arrange another time. Orders not collected within two days are forfeited and not refunded.",
      ],
    },
    {
      h: "Food and allergens",
      p: [
        "Everything is handmade, and the allergens in each product are listed on its packaging. Our kitchen handles many ingredients, so we cannot guarantee that any product is free of traces of allergens. If you have a severe allergy, please contact us before ordering.",
        "Best enjoyed within seven days.",
      ],
    },
    {
      h: "Limitation of liability",
      p: [
        "To the fullest extent permitted by law, our liability for any order is limited to the amount you paid for that order. Nothing in these terms limits your rights as a consumer under applicable law.",
      ],
    },
    {
      h: "Governing law",
      p: [
        "These terms are governed by the laws of the Province of British Columbia and the federal laws of Canada that apply there.",
      ],
    },
    {
      h: "Changes",
      p: [
        "We may update these terms from time to time. The date at the top of this page shows when they were last updated. Orders placed before an update are governed by the terms in effect when you ordered.",
      ],
    },
    {
      h: "Contact us",
      p: [
        COMPANY.name,
        COMPANY.address,
        `Email: ${COMPANY.email}`,
      ],
    },
  ],
};

export const LEGAL: Record<"privacy" | "terms", Record<Locale, LegalDoc>> = {
  privacy: { zh: privacyZh, en: privacyEn },
  terms: { zh: termsZh, en: termsEn },
};
