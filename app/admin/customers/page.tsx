import { serviceClient } from "@/lib/supabase";
import { requireAdmin } from "@/lib/admin-guard";
import { PAID_STATUSES } from "@/lib/orders";
import { CustomersTable, type CustomerRow } from "@/components/CustomersTable";
import { ORDERS } from "@/lib/seed";

export const dynamic = "force-dynamic";

type Profile = {
  id: string; email: string; full_name: string | null; phone: string | null;
  locale: string; is_admin: boolean; created_at: string;
};
type OrderLite = {
  profile_id: string | null; order_no: string; status: string; total_cents: number;
  payment_method: string | null; created_at: string; contact_name: string; contact_phone: string;
  order_items: { quantity: number }[] | null;
};
type Sub = { email: string; unsubscribed_at: string | null; consented_at: string; source: string | null };
type AuthInfo = { lastSignInAt: string | null; provider: string | null };

const PAID = new Set<string>(PAID_STATUSES);

/** N 天前的时间戳（放在组件外，渲染保持纯函数） */
function daysAgo(n: number): number {
  return Date.now() - n * 86400_000;
}

/** 登录方式和最近登录时间只在 auth.users 里，用管理接口分页读 */
async function loadAuthInfo(db: NonNullable<ReturnType<typeof serviceClient>>): Promise<Map<string, AuthInfo>> {
  const map = new Map<string, AuthInfo>();
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error || !data) break;
    for (const u of data.users) {
      const providers = (u.app_metadata?.providers as string[] | undefined) ?? [u.app_metadata?.provider as string].filter(Boolean);
      map.set(u.id, {
        lastSignInAt: u.last_sign_in_at ?? null,
        provider: providers.includes("google") ? "google" : providers.length ? "email" : null,
      });
    }
    if (data.users.length < 1000) break;
  }
  return map;
}

/** 演示模式：用示例订单拼几个示例用户，看版式用 */
function demoRows(): CustomerRow[] {
  const byEmail = new Map<string, typeof ORDERS>();
  for (const o of ORDERS) byEmail.set(o.contact_email, [...(byEmail.get(o.contact_email) ?? []), o]);
  return [...byEmail.values()].map((list, i) => {
    const paid = list.filter((x) => PAID.has(x.status));
    const first = list[0];
    return {
      id: first.contact_email, email: first.contact_email, name: first.contact_name, phone: first.contact_phone,
      locale: "zh", isAdmin: false, registeredAt: first.created_at, lastSignInAt: first.created_at,
      provider: i % 2 ? "email" : "google",
      paidOrders: paid.length, boxes: paid.reduce((n, x) => n + x.items.reduce((m, it) => m + it.quantity, 0), 0),
      spentCents: paid.reduce((n, x) => n + x.total_cents, 0), lastPaidAt: paid[0]?.created_at ?? null,
      unpaidOrders: list.length - paid.length,
      subscription: i === 0 ? "subscribed" : i === 3 ? "unsubscribed" : "none",
      subscribedAt: i === 0 ? first.created_at : null, subSource: i === 0 ? "home-zh" : null,
      orders: list.map((x) => ({
        orderNo: x.order_no, status: x.status, totalCents: x.total_cents, method: x.payment_method ?? null,
        createdAt: x.created_at, boxes: x.items.reduce((m, it) => m + it.quantity, 0),
      })),
    };
  });
}

/** 已注册的用户：买了什么、有没有订阅 */
export default async function CustomersAdmin() {
  await requireAdmin();
  const db = serviceClient();

  let rows: CustomerRow[] = db ? [] : demoRows();
  let subsOnly = 0;
  if (db) {
    const [p, o, w, auth] = await Promise.all([
      db.from("profiles").select("id, email, full_name, phone, locale, is_admin, created_at").order("created_at", { ascending: false }),
      db.from("orders")
        .select("profile_id, order_no, status, total_cents, payment_method, created_at, contact_name, contact_phone, order_items(quantity)")
        .not("profile_id", "is", null).order("created_at", { ascending: false }),
      db.from("waitlist").select("email, unsubscribed_at, consented_at, source"),
      loadAuthInfo(db).catch(() => new Map<string, AuthInfo>()),
    ]);
    const profiles = (p.data ?? []) as Profile[];
    const orders = (o.data ?? []) as OrderLite[];
    const subs = new Map(((w.data ?? []) as Sub[]).map((s) => [s.email.trim().toLowerCase(), s]));

    const byUser = new Map<string, OrderLite[]>();
    for (const ord of orders) {
      if (!ord.profile_id) continue;
      const list = byUser.get(ord.profile_id) ?? [];
      list.push(ord);
      byUser.set(ord.profile_id, list);
    }

    const registered = new Set<string>();
    rows = profiles.map((u) => {
      const email = u.email.trim().toLowerCase();
      registered.add(email);
      const list = byUser.get(u.id) ?? [];
      const paid = list.filter((x) => PAID.has(x.status));
      const latest = list[0];
      const sub = subs.get(email);
      const a = auth.get(u.id);
      return {
        id: u.id,
        email: u.email,
        name: u.full_name?.trim() || latest?.contact_name || null,
        phone: u.phone?.trim() || latest?.contact_phone || null,
        locale: u.locale,
        isAdmin: u.is_admin,
        registeredAt: u.created_at,
        lastSignInAt: a?.lastSignInAt ?? null,
        provider: a?.provider ?? null,
        paidOrders: paid.length,
        boxes: paid.reduce((n, x) => n + (x.order_items ?? []).reduce((m, i) => m + i.quantity, 0), 0),
        spentCents: paid.reduce((n, x) => n + x.total_cents, 0),
        lastPaidAt: paid[0]?.created_at ?? null,
        unpaidOrders: list.length - paid.length,
        subscription: !sub ? "none" : sub.unsubscribed_at ? "unsubscribed" : "subscribed",
        subscribedAt: sub?.consented_at ?? null,
        subSource: sub?.source ?? null,
        orders: list.slice(0, 20).map((x) => ({
          orderNo: x.order_no, status: x.status, totalCents: x.total_cents,
          method: x.payment_method, createdAt: x.created_at,
          boxes: (x.order_items ?? []).reduce((m, i) => m + i.quantity, 0),
        })),
      } satisfies CustomerRow;
    });
    subsOnly = [...subs.values()].filter((s) => !s.unsubscribed_at && !registered.has(s.email.trim().toLowerCase())).length;
  }

  const buyers = rows.filter((r) => r.paidOrders > 0);
  const repeat = rows.filter((r) => r.paidOrders > 1);
  const subscribed = rows.filter((r) => r.subscription === "subscribed");
  const weekAgo = daysAgo(7);
  const last7 = rows.filter((r) => new Date(r.registeredAt).getTime() > weekAgo).length;

  return (
    <>
      <div className="admin-head">
        <div>
          <div className="section-index">customers</div>
          <h1>用户</h1>
          <p className="admin-sub">
            所有注册过的账号：买过什么、花了多少、有没有订阅邮件。点一行可以看这个人的全部订单。
            「订阅」指在邮件名单里（邮件群发会发给他），没退订。
          </p>
        </div>
      </div>

      <div className="stat-grid" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
        <div className="stat stat-accent">
          <div className="stat-key">注册用户</div>
          <div className="stat-val">{rows.length}</div>
          <div className="stat-note">最近 7 天新增 {last7}</div>
        </div>
        <div className="stat">
          <div className="stat-key">付过款的</div>
          <div className="stat-val">{buyers.length}</div>
          <div className="stat-note">占 {rows.length ? Math.round((buyers.length / rows.length) * 100) : 0}%</div>
        </div>
        <div className="stat">
          <div className="stat-key">回头客</div>
          <div className="stat-val">{repeat.length}</div>
          <div className="stat-note">付款 2 单及以上</div>
        </div>
        <div className="stat">
          <div className="stat-key">订阅中</div>
          <div className="stat-val">{subscribed.length}</div>
          <div className="stat-note">另有 {subsOnly} 人只订阅、没注册</div>
        </div>
      </div>

      <CustomersTable rows={rows} />
    </>
  );
}
