import { SITE_URL } from "./site";
import { C, emailLayout, esc, para } from "./email-layout";

/**
 * 商业邮件的合规要素。
 *
 * CASL（加拿大反垃圾邮件法）要求每封商业电子邮件必须包含：
 *   1. 发件人身份（名称）
 *   2. 可联系到发件人的地址 —— 包含有效的实体邮寄地址
 *   3. 可用的退订方式，且退订链接自发送起至少 60 天内有效
 *
 * 实体地址就写在下面，搬家了直接改那一行。
 */
export const SENDER_NAME = "Cat Nap Baking Ltd.";

/** 实体邮寄地址，CASL 要求每封营销邮件都带 */
export const SENDER_ADDRESS = "7771 Westminster Hwy, Richmond, BC V6X 1A4, Canada";

export const marketingConfigured = Boolean(process.env.RESEND_API_KEY);

/** 缺什么就说缺什么，别让运营对着一个笼统的失败发呆 */
export function marketingBlockers(): string[] {
  const out: string[] = [];
  if (!process.env.RESEND_API_KEY) out.push("RESEND_API_KEY 未配置，邮件发不出去");
  return out;
}

export function unsubscribeUrl(token: string): string {
  return `${SITE_URL}/unsubscribe?token=${encodeURIComponent(token)}`;
}

/** 极简 markdown：只支持空行分段，够写一封通知了，也避免引入解析库 */
function paragraphs(body: string): string {
  return body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => para(esc(p).replace(/\n/g, "<br />")))
    .join("");
}

/**
 * 群发邮件的 HTML。版式和订单邮件同一套；页脚的 CASL 三要素
 * （发件人身份、实体地址、退订链接）齐全，不可省略。
 */
export function campaignHtml(opts: {
  body: string;
  token: string;
  locale: "zh" | "en";
  preheader?: string;
}): string {
  const zh = opts.locale === "zh";
  const unsub = unsubscribeUrl(opts.token);
  const why = zh
    ? "您收到这封邮件，是因为您在我们网站上留下了邮箱并同意接收通知。"
    : "You are receiving this because you signed up for updates on our website.";

  return emailLayout({
    lang: opts.locale,
    preheader: opts.preheader ?? opts.body.split("\n")[0].slice(0, 80),
    body: paragraphs(opts.body),
    footer: `
      <p style="margin:0 0 6px">${why}</p>
      <p style="margin:0 0 6px">${esc(SENDER_NAME)} · ${esc(SENDER_ADDRESS)}</p>
      <p style="margin:0"><a href="${unsub}" style="color:${C.clay}">${zh ? "退订" : "Unsubscribe"}</a></p>`,
  });
}
