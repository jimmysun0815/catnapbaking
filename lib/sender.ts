import { serviceClient } from "./supabase";

/**
 * 邮件发件人。优先级：后台「站点设置」> 环境变量 EMAIL_FROM > 默认值。
 * 订单确认、取货提醒、营销群发都从这里取，改一处全部生效。
 */
export const DEFAULT_SENDER = { name: "不太甜研究所", address: "orders@catnapbaking.com" };

export type Sender = {
  name: string;
  address: string;
  /** 拼好的 From 头：名称 <地址> */
  from: string;
  source: "settings" | "env" | "default";
};

function compose(name: string, address: string, source: Sender["source"]): Sender {
  return { name, address, from: `${name} <${address}>`, source };
}

/** 拆 "名称 <地址>" 或只有地址的写法 */
function parse(raw: string): { name: string; address: string } | null {
  const m = /^\s*"?([^"<]*?)"?\s*<\s*([^>\s]+@[^>\s]+)\s*>\s*$/.exec(raw);
  if (m) return { name: m[1].trim() || DEFAULT_SENDER.name, address: m[2] };
  const bare = raw.trim().replace(/^["']|["']$/g, "");
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(bare) ? { name: DEFAULT_SENDER.name, address: bare } : null;
}

export async function getSender(): Promise<Sender> {
  const db = serviceClient();
  if (db) {
    // 迁移 013 没执行时这两列不存在，查询报错，直接往下退
    const { data, error } = await db
      .from("site_settings").select("email_from_name, email_from_address").eq("id", 1).maybeSingle();
    const address = !error ? (data?.email_from_address as string | null)?.trim() : null;
    if (address) {
      const name = (data?.email_from_name as string | null)?.trim() || DEFAULT_SENDER.name;
      return compose(name, address, "settings");
    }
  }
  const env = process.env.EMAIL_FROM ? parse(process.env.EMAIL_FROM) : null;
  if (env) return compose(env.name, env.address, "env");
  return compose(DEFAULT_SENDER.name, DEFAULT_SENDER.address, "default");
}
