import { cache } from "react";
import { serviceClient } from "./supabase";

export type WeChatContact = { wechatId: string | null; wechatQrUrl: string | null };

/**
 * 店里的微信号和二维码，存在 site_settings 里，后台「站点设置」可改。
 * 迁移 012 没执行时这两列不存在，查询会报错，这里当作没配，前台不显示。
 */
export const getWeChatContact = cache(async (): Promise<WeChatContact> => {
  const db = serviceClient();
  if (!db) return { wechatId: null, wechatQrUrl: null };
  const { data, error } = await db
    .from("site_settings").select("wechat_id, wechat_qr_url").eq("id", 1).maybeSingle();
  if (error || !data) return { wechatId: null, wechatQrUrl: null };
  return {
    wechatId: (data.wechat_id as string | null)?.trim() || null,
    wechatQrUrl: (data.wechat_qr_url as string | null)?.trim() || null,
  };
});
