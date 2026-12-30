import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUser, type SessionUser } from "./supabase/server";
import { browserClient, isConfigured, serviceClient } from "./supabase";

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

/**
 * 接口版：不跳转，返回是否放行。
 * 网页带 cookie；收银 App 没有 cookie，用 Authorization: Bearer <登录令牌>，认的是同一批管理员账号。
 */
export async function isAdminRequest(): Promise<boolean> {
  if (!isConfigured) return true;
  const bearer = /^Bearer (\S+)$/i.exec((await headers()).get("authorization") ?? "")?.[1];
  if (bearer) return isAdminToken(bearer);
  const user = await getSessionUser();
  return !!user?.isAdmin;
}

async function isAdminToken(token: string): Promise<boolean> {
  const db = serviceClient();
  if (!db) return false;
  // 交给 Supabase 验证令牌，不自己解析
  const { data } = await browserClient()!.auth.getUser(token);
  if (!data.user) return false;
  const { data: profile } = await db.from("profiles").select("is_admin").eq("id", data.user.id).maybeSingle();
  return profile?.is_admin === true;
}
