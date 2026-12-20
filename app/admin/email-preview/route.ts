import { isAdminRequest } from "@/lib/admin-guard";
import { receiptEmail, reminderEmail, sampleOrder, testEmail } from "@/lib/email";
import { getWeChatContact } from "@/lib/contact";
import { getSender } from "@/lib/sender";
import { shopParts } from "@/lib/time";

/**
 * 后台预览邮件长什么样：/admin/email-preview?type=receipt&lang=zh&pickup=weekend
 * 用示例订单渲染，不发信、不查真实订单。
 * pickup：fri（周五，厨房）/ weekend（周六，Richmond Centre）/ later（之后再约，两处都列）；
 * 不传就用示例订单默认的两天后。
 */
function nextShopWeekday(weekday: number, utcHour: number): string {
  const d = new Date();
  d.setUTCHours(utcHour, 0, 0, 0);
  for (let i = 1; i <= 8; i++) {
    const iso = new Date(d.getTime() + i * 86400_000).toISOString();
    if (shopParts(iso).weekday === weekday) return iso;
  }
  return d.toISOString();
}

/**
 */
export async function GET(req: Request) {
  if (!(await isAdminRequest())) return new Response("forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const lang = sp.get("lang") === "en" ? "en" : "zh";
  const type = sp.get("type") ?? "receipt";

  const order = sampleOrder();
  const pickup = sp.get("pickup");
  if (pickup === "later") order.pickup_slots = null;
  else if (pickup === "fri" || pickup === "weekend") {
    // 周五 02:00 UTC = 温哥华周四/五傍晚，按店铺时区找下一个周五 18:00、周六 10:00
    const start = pickup === "fri" ? nextShopWeekday(5, 2) : nextShopWeekday(6, 18);
    order.pickup_slots = { starts_at: start, ends_at: new Date(new Date(start).getTime() + 1800_000).toISOString() };
  }
  const wechat = await getWeChatContact();
  const mail = type === "reminder" ? reminderEmail(order, lang, wechat)
    : type === "test" ? testEmail((await getSender()).from)
    : receiptEmail(order, lang, wechat);

  return new Response(mail.html, {
    headers: { "content-type": "text/html; charset=utf-8", "x-email-subject": encodeURIComponent(mail.subject) },
  });
}
