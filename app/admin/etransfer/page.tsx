import { requireAdmin } from "@/lib/admin-guard";
import { serviceClient } from "@/lib/supabase";
import { getEtransferSettings, lateCutoff } from "@/lib/etransfer-server";
import { gmailConfigured } from "@/lib/gmail";
import { telegramConfigured } from "@/lib/notify";
import { EtransferAdmin, type ReceiptRow, type AwaitingRow } from "@/components/EtransferAdmin";

export const dynamic = "force-dynamic";

export default async function EtransferAdminPage() {
  await requireAdmin();
  const db = serviceClient();
  const settings = await getEtransferSettings();

  let review: ReceiptRow[] = [];
  let recent: ReceiptRow[] = [];
  let others: ReceiptRow[] = [];
  let awaiting: AwaitingRow[] = [];
  let candidates: AwaitingRow[] = [];

  if (db && settings.ready) {
    const recSelect = "id, amount_cents, sender_name, message, reference, received_at, status, match_note, verified, "
      + "order:orders!etransfer_receipts_order_id_fkey(order_no), "
      + "suggested:orders!etransfer_receipts_suggested_order_id_fkey(id, order_no, contact_name)";
    const since = lateCutoff();
    const [rv, rc, ot, aw] = await Promise.all([
      db.from("etransfer_receipts").select(recSelect).eq("status", "review").order("received_at", { ascending: false }),
      // 和订单有关的：确认了的，或者在后台手动处理过的
      db.from("etransfer_receipts").select(recSelect)
        .or("status.eq.matched,and(status.eq.ignored,resolved_at.not.is.null)")
        .order("received_at", { ascending: false }).limit(30),
      // 系统判断和订单无关、静默记下的其他汇款
      db.from("etransfer_receipts").select(recSelect).eq("status", "ignored").is("resolved_at", null)
        .order("received_at", { ascending: false }).limit(30),
      db.from("orders")
        .select("id, order_no, status, contact_name, contact_phone, etransfer_amount_cents, total_cents, expires_at, created_at")
        .eq("payment_method", "etransfer")
        .or(`status.eq.pending,and(status.in.(expired,cancelled),created_at.gt.${since})`)
        .order("created_at", { ascending: false }),
    ]);
    review = (rv.data ?? []) as unknown as ReceiptRow[];
    recent = (rc.data ?? []) as unknown as ReceiptRow[];
    others = (ot.data ?? []) as unknown as ReceiptRow[];
    candidates = (aw.data ?? []) as AwaitingRow[];
    awaiting = candidates.filter((o) => o.status === "pending");
  }

  return (
    <>
      <div className="admin-head">
        <div>
          <div className="section-index">e-transfer</div>
          <h1>e-Transfer 对账</h1>
          <p className="admin-sub">
            网站每 15 秒读一次 info@ 收到的 Interac 到账通知（顾客开着付款页时每 10 秒）。金额和备注里的订单号都对上的自动确认；和某张待付款订单有关但没对全的，在这里处理；和订单无关的其他汇款不提醒，收在页面最下面。
          </p>
        </div>
      </div>
      <EtransferAdmin
        ready={settings.ready}
        hasDb={Boolean(db)}
        enabled={settings.enabled}
        gmail={{ configured: gmailConfigured, lastSyncAt: settings.gmailLastSyncAt, lastError: settings.gmailLastError }}
        telegram={{ configured: telegramConfigured, chatId: process.env.TELEGRAM_CHAT_ID ?? settings.telegramChatId }}
        review={review}
        recent={recent}
        others={others}
        awaiting={awaiting}
        candidates={candidates}
      />
    </>
  );
}
