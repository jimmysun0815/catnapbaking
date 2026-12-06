/**
 * 只读访问收款邮箱（info@，Google Workspace），用来读 Interac 的到账通知。
 *
 * 授权用 OAuth refresh token，权限只有 gmail.readonly：能读，不能发、不能删、不能改。
 * 三个环境变量：GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET / GMAIL_REFRESH_TOKEN。
 */

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";

export const gmailConfigured = Boolean(
  process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REFRESH_TOKEN
);

export class GmailError extends Error {}

async function accessToken(): Promise<string> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GMAIL_CLIENT_ID ?? "",
      client_secret: process.env.GMAIL_CLIENT_SECRET ?? "",
      refresh_token: process.env.GMAIL_REFRESH_TOKEN ?? "",
      grant_type: "refresh_token",
    }),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    // invalid_grant = 授权被撤销或过期，要重新做一次授权
    throw new GmailError(`Gmail 授权失败：${data.error ?? res.status}${data.error_description ? `（${data.error_description}）` : ""}`);
  }
  return data.access_token as string;
}

type Part = {
  mimeType?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string };
  parts?: Part[];
};
export type RawMessage = { id: string; internalDate: string; payload: Part };

/** 最近几天 Interac 发来的邮件 id，新的在前 */
async function listInteracIds(token: string, days: number): Promise<string[]> {
  const q = encodeURIComponent(`from:interac.ca newer_than:${days}d`);
  const res = await fetch(`${API}/messages?q=${q}&maxResults=50`, {
    headers: { authorization: `Bearer ${token}` }, cache: "no-store",
  });
  if (!res.ok) throw new GmailError(`读取邮件列表失败：${res.status} ${await res.text().catch(() => "")}`);
  const data = await res.json();
  return ((data.messages ?? []) as { id: string }[]).map((m) => m.id);
}

async function getMessage(token: string, id: string): Promise<RawMessage> {
  const res = await fetch(`${API}/messages/${id}?format=full`, {
    headers: { authorization: `Bearer ${token}` }, cache: "no-store",
  });
  if (!res.ok) throw new GmailError(`读取邮件失败：${res.status}`);
  return res.json();
}

/**
 * 读最近的 Interac 邮件。skip 里的 id 已经处理过，不再下载正文。
 */
export async function fetchInteracMessages(skip: Set<string>, days = 4): Promise<RawMessage[]> {
  const token = await accessToken();
  const ids = (await listInteracIds(token, days)).filter((id) => !skip.has(id));
  const out: RawMessage[] = [];
  for (const id of ids) out.push(await getMessage(token, id));
  return out;
}

// ---------------------------------------------------------------- 解析（纯函数，可以单独测）

const b64 = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");

function walk(p: Part, mime: string): string | null {
  if (p.mimeType === mime && p.body?.data) return b64(p.body.data);
  for (const c of p.parts ?? []) {
    const hit = walk(c, mime);
    if (hit) return hit;
  }
  return null;
}

export function header(msg: RawMessage, name: string): string[] {
  return (msg.payload.headers ?? []).filter((h) => h.name.toLowerCase() === name.toLowerCase()).map((h) => h.value);
}

/** HTML 转成一行一行的纯文本：块级标签换行，去掉其余标签和实体 */
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|td|th|h\d|li|table|span)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&").replace(/&#36;|&dollar;/gi, "$")
    .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}

export function messageText(msg: RawMessage): string {
  const html = walk(msg.payload, "text/html");
  if (html) return htmlToText(html);
  return (walk(msg.payload, "text/plain") ?? "").replace(/\r/g, "");
}

export type ParsedDeposit = {
  isDeposit: boolean;
  amountCents: number | null;
  sender: string | null;
  message: string | null;
  reference: string | null;
  sentOn: string | null;
};

/** 英文和法文的字段名。Interac 的通知按收款人的语言设置发 */
const LABELS = {
  message: ["Message", "Message de l'expéditeur"],
  date: ["Date"],
  reference: ["Reference Number", "Numéro de référence"],
  sender: ["Sent From", "Envoyé par", "Expéditeur"],
  amount: ["Amount", "Montant"],
};
const ALL_LABELS = Object.values(LABELS).flat();

/**
 * 从到账通知的正文里取字段。正文是 htmlToText 之后的一行一行：
 *   Message:
 *   Test cn-261206-001
 *   Date:
 *   Dec 6, 2026
 *   ...
 * 字段值可能和标签在同一行，也可能在下一行；没写备注时 Message 这一项可能整个不出现。
 */
export function parseDeposit(text: string): ParsedDeposit {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const isLabel = (l: string) => ALL_LABELS.some((lab) => new RegExp(`^${lab}\\s*:?$`, "i").test(l));

  const field = (names: string[]): string | null => {
    for (let i = 0; i < lines.length; i++) {
      for (const n of names) {
        const m = new RegExp(`^${n}\\s*:\\s*(.*)$`, "i").exec(lines[i]) ?? (new RegExp(`^${n}$`, "i").test(lines[i]) ? [lines[i], ""] : null);
        if (!m) continue;
        if (m[1]) return m[1].trim();
        const next = lines[i + 1];
        return next && !isLabel(next) ? next.trim() : "";
      }
    }
    return null;
  };

  const rawAmount = field(LABELS.amount);
  const money = /\$\s*([\d,]+\.\d{2})/.exec(rawAmount ?? "") ?? /([\d\s,]+[.,]\d{2})\s*\$/.exec(rawAmount ?? "");
  const amountCents = money ? Math.round(parseFloat(money[1].replace(/[\s,](?=\d{3}\b)/g, "").replace(",", ".")) * 100) : null;

  const isDeposit = /funds deposited|automatically deposited|fonds déposés|déposés automatiquement/i.test(text);
  const reference = field(LABELS.reference);
  return {
    isDeposit,
    amountCents,
    sender: field(LABELS.sender) || null,
    message: field(LABELS.message) || null,
    reference: reference && /^[A-Za-z0-9]{6,}$/.test(reference) ? reference : null,
    sentOn: field(LABELS.date) || null,
  };
}

/**
 * 邮件是不是真的从 Interac 来的：发件域名是 interac.ca，且 Gmail 收信时验过签名（DKIM 通过）。
 * 只看 From 不够，From 谁都能伪造；DKIM 结果是 Gmail 自己写进去的，外人改不了。
 */
export function isVerifiedInterac(msg: RawMessage): boolean {
  const from = header(msg, "From").join(" ");
  if (!/@([a-z0-9-]+\.)*interac\.ca>?\s*$/i.test(from.trim())) return false;
  const auth = header(msg, "Authentication-Results").join(" ; ");
  // 例：dkim=pass header.i=@payments.interac.ca header.s=... ；也接受 header.d=
  return /dkim=pass[^;]*header\.(i|d)=@?([a-z0-9-]+\.)*interac\.ca/i.test(auth);
}
