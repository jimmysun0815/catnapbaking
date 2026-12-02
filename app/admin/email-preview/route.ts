import { isAdminRequest } from "@/lib/admin-guard";
import { receiptEmail, reminderEmail, sampleOrder, testEmail } from "@/lib/email";
import { getWeChatContact } from "@/lib/contact";
import { getSender } from "@/lib/sender";

/**
 * 后台预览邮件长什么样：/admin/email-preview?type=receipt&lang=zh
 * 用示例订单渲染，不发信、不查真实订单。
 */
export async function GET(req: Request) {
  if (!(await isAdminRequest())) return new Response("forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const lang = sp.get("lang") === "en" ? "en" : "zh";
  const type = sp.get("type") ?? "receipt";

  const order = sampleOrder();
  const wechat = await getWeChatContact();
  const mail = type === "reminder" ? reminderEmail(order, lang, wechat)
    : type === "test" ? testEmail((await getSender()).from)
    : receiptEmail(order, lang, wechat);

  return new Response(mail.html, {
    headers: { "content-type": "text/html; charset=utf-8", "x-email-subject": encodeURIComponent(mail.subject) },
  });
}
