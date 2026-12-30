import { createHash, timingSafeEqual } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUser, type SessionUser } from "./supabase/server";
import { isConfigured } from "./supabase";

/**
 * 后台准入。必须是登录用户，且 profiles.is_admin = true。
 *
 * 注意：后台页面用的是 serviceClient，它绕过行级权限，
 * 所以数据库那层的 RLS 在这里保护不到，必须在进页面前就拦住。
 */
export async function requireAdmin(): Promise<SessionUser | null> {
  // 没接 Supabase 时（本地演示）放行，否则本地根本进不去后台
  if (!isConfigured) return null;

  const user = await getSessionUser();
  if (!user) redirect("/zh/login?next=%2Fadmin");
  if (!user.isAdmin) redirect("/zh/no-access");
  return user;
}

/** 接口版：不跳转，返回是否放行 */
export async function isAdminRequest(): Promise<boolean> {
  if (!isConfigured) return true;
  const user = await getSessionUser();
  return !!user?.isAdmin;
}

/**
 * 收款 App 的专用密钥（随机 256 位）的 SHA-256。这里只有指纹，反推不出密钥，可以放在代码里。
 * 密钥本身在店主电脑的 app/secrets.json，打包时写进 App。
 * 手机丢了：重新生成密钥，换掉这一行，部署后旧 App 立刻失效。
 */
const MARKET_APP_KEY_SHA256 = "c0a88130335204ef169be98c12cb8fe7d3ea4536972749a16ef2dcab20e93491";

/** 只给线下收款的几个接口用：管理员，或者带着专用密钥的收款 App。这个密钥进不了后台其他地方 */
export async function isMarketRequest(): Promise<boolean> {
  const key = /^Bearer (\S+)$/i.exec((await headers()).get("authorization") ?? "")?.[1];
  if (!key) return isAdminRequest();
  const hash = createHash("sha256").update(key).digest();
  return timingSafeEqual(hash, Buffer.from(MARKET_APP_KEY_SHA256, "hex"));
}
