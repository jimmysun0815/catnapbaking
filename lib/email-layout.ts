/**
 * 邮件版式，和网站同一套视觉：
 *   米色底 #f5f0e6、深可可色文字 #33241e、陶土红 #b65f3e、焦糖金 #e9bb67，
 *   衬线标题、字距拉开的小号栏目标签、细分隔线、方角。
 *
 * 邮件客户端不加载网页字体，也不认 flex / grid，所以：
 *   - 字体用系统自带的同类字体顶上（宋体 / 苹方 / Georgia）
 *   - 排版一律用 table，样式全部写在行内
 *   - 宽度 560px 封顶，手机上自动缩窄
 *
 * supabase/templates/ 下的登录验证码模板是用这里的版式生成的静态 HTML，
 * 这里改了颜色或字体，那边要重新生成并重新贴进 Supabase 后台。
 */
import { SITE_URL } from "./site";

export const C = {
  cream: "#f5f0e6",
  card: "#ece1ce",
  paper: "#fff9ed",
  cocoa: "#33241e",
  muted: "#8a6853",
  soft: "#6c5042",
  clay: "#b65f3e",
  gold: "#e9bb67",
  line: "#d8c9b3",
  green: "#4a6b46",
};

export const SERIF = "'Songti SC','Noto Serif SC','STSong',Georgia,'Times New Roman',serif";
export const SANS = "-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei','Helvetica Neue',Arial,sans-serif";

/** 顾客填的内容要转义后才能拼进 HTML，否则名字里带个 < 就能把邮件排版搞坏 */
export function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

/** 栏目小标签，对应网站的 .section-index */
export function eyebrow(text: string): string {
  return `<div style="font-family:${SANS};font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:${C.muted};margin:0 0 10px">${text}</div>`;
}

export function heading(text: string): string {
  return `<h1 style="font-family:${SERIF};font-size:28px;line-height:1.3;font-weight:500;letter-spacing:-.02em;color:${C.cocoa};margin:0 0 14px">${text}</h1>`;
}

export function para(html: string, opts: { muted?: boolean; size?: number } = {}): string {
  return `<p style="font-family:${SANS};font-size:${opts.size ?? 15}px;line-height:1.85;color:${opts.muted ? C.soft : C.cocoa};margin:0 0 14px">${html}</p>`;
}

/** 深色胶囊按钮，对应网站顶栏的「预订本周曲奇」 */
export function button(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 6px"><tr>
    <td style="background:#39251e;border-radius:100px">
      <a href="${href}" style="display:inline-block;padding:13px 24px;font-family:${SANS};font-size:14px;letter-spacing:.04em;color:#fff5e4;text-decoration:none">${label}&nbsp;&nbsp;↗</a>
    </td>
  </tr></table>`;
}

/** 浅卡片色块，对应网站的取货卡片 */
export function panel(inner: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.card};margin:20px 0"><tr>
    <td style="padding:20px 22px">${inner}</td>
  </tr></table>`;
}

/** 色块里的一行「标签 / 内容」 */
export function field(label: string, valueHtml: string, last = false): string {
  return `<div style="margin:0 0 ${last ? 0 : 14}px">
    <div style="font-family:${SANS};font-size:10.5px;letter-spacing:.16em;text-transform:uppercase;color:${C.muted};margin:0 0 4px">${label}</div>
    <div style="font-family:${SERIF};font-size:17px;line-height:1.5;color:${C.cocoa}">${valueHtml}</div>
  </div>`;
}

/**
 * 整封邮件。preheader 是收件箱列表里标题后面那行灰字，不写的话会显示正文开头的乱七八糟内容。
 * footer 不传时用默认的公司落款。
 */
export function emailLayout(opts: {
  lang: "zh" | "en";
  preheader: string;
  body: string;
  footer?: string;
}): string {
  const zh = opts.lang === "zh";
  const footer = opts.footer ?? `
    <p style="margin:0 0 4px">不太甜研究所 · Cat Nap Baking Ltd.</p>
    <p style="margin:0">Richmond, British Columbia · <a href="${SITE_URL}" style="color:${C.muted}">catnapbaking.com</a></p>`;

  return `<!doctype html>
<html lang="${zh ? "zh-CN" : "en-CA"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
</head>
<body style="margin:0;padding:0;background:${C.cream}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.cream}">${esc(opts.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.cream}">
  <tr><td align="center" style="padding:32px 16px 40px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
      <tr><td style="padding:0 4px 26px">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td style="padding-right:11px;vertical-align:middle">
            <img src="${SITE_URL}/brand/cat-nap-mark-128.png" width="44" height="44" alt=""
                 style="display:block;border-radius:50%;background:${C.gold}" />
          </td>
          <td style="vertical-align:middle">
            <div style="font-family:${SERIF};font-size:16px;font-weight:700;letter-spacing:.06em;color:${C.cocoa}">不太甜研究所</div>
            <div style="font-family:${SANS};font-size:9px;letter-spacing:.2em;color:${C.muted};margin-top:2px">CAT NAP BAKING</div>
          </td>
        </tr></table>
      </td></tr>
      <tr><td style="background:${C.paper};border-top:3px solid ${C.clay};padding:34px 30px 30px">
        ${opts.body}
      </td></tr>
      <tr><td style="padding:20px 4px 0;font-family:${SANS};font-size:12px;line-height:1.8;color:${C.muted}">
        ${footer}
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}
