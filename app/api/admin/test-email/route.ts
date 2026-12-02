import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdminRequest } from "@/lib/admin-guard";
import { sendTestEmail } from "@/lib/email";
import { fail } from "@/lib/admin-api";

/** 后台发一封测试邮件，把 Resend 的结果原样带回来 */
const Body = z.object({ to: z.string().trim().email() });

export async function POST(req: Request) {
  if (!(await isAdminRequest())) return fail("forbidden", 403);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("请填一个有效的邮箱", 400);
  const r = await sendTestEmail(parsed.data.to);
  return r.ok ? NextResponse.json({ ok: true }) : fail(r.error, 502);
}
