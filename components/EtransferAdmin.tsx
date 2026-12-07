"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatCents } from "@/lib/money";
import { shortOrderNo } from "@/lib/order-label";

export type ReceiptRow = {
  id: string; amount_cents: number | null; sender_name: string | null; message: string | null;
  reference: string | null; received_at: string; status: string; match_note: string | null; verified: boolean;
  order: { order_no: string } | null;
  suggested: { id: string; order_no: string; contact_name: string } | null;
};
export type AwaitingRow = {
  id: string; order_no: string; status: string; contact_name: string; contact_phone: string;
  etransfer_amount_cents: number | null; total_cents: number; expires_at: string | null; created_at: string;
};

const when = (iso: string | null) => iso
  ? new Date(iso).toLocaleString("zh-CN", { timeZone: "America/Vancouver", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })
  : "—";
const money = (c: number | null) => (c == null ? "?" : formatCents(c));
const STATUS: Record<string, string> = { matched: "已确认", ignored: "已忽略", rejected: "已拒绝", review: "待处理" };

async function call(body: Record<string, unknown>): Promise<{ ok: boolean; error?: string; [k: string]: unknown }> {
  const res = await fetch("/api/admin/etransfer", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return res.ok ? { ok: true, ...data } : { ok: false, error: data.error ?? `HTTP ${res.status}` };
}

/** 点一次变成「再点一次确认」，3 秒后复原。避免手滑，也不弹浏览器对话框 */
function ConfirmButton({ label, confirmLabel, onConfirm, danger, disabled }: {
  label: string; confirmLabel: string; onConfirm: () => void; danger?: boolean; disabled?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  return (
    <button type="button" disabled={disabled}
      className={`admin-btn ${danger ? "admin-btn-danger" : ""} ${armed ? "is-armed" : ""}`}
      onClick={() => {
        if (armed) { setArmed(false); onConfirm(); return; }
        setArmed(true);
        setTimeout(() => setArmed(false), 3000);
      }}>
      {armed ? confirmLabel : label}
    </button>
  );
}

export function EtransferAdmin(props: {
  ready: boolean; hasDb: boolean; enabled: boolean;
  gmail: { configured: boolean; lastSyncAt: string | null; lastError: string | null };
  telegram: { configured: boolean; chatId: string | null };
  review: ReceiptRow[]; recent: ReceiptRow[]; others: ReceiptRow[]; awaiting: AwaitingRow[]; candidates: AwaitingRow[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [chats, setChats] = useState<{ id: string; title: string }[] | null>(null);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [manualChat, setManualChat] = useState("");

  async function run(key: string, body: Record<string, unknown>, okText: string | ((r: Record<string, unknown>) => string)) {
    setBusy(key); setMsg(null);
    const r = await call(body);
    setBusy(null);
    if (!r.ok) { setMsg({ ok: false, text: r.error ?? "操作失败" }); return r; }
    setMsg({ ok: true, text: typeof okText === "string" ? okText : okText(r) });
    router.refresh();
    return r;
  }

  if (!props.hasDb) return <p className="notice-box" style={{ marginTop: 24 }}>演示模式没有数据库，这一页要连上 Supabase 才能用。</p>;
  if (!props.ready) {
    return (
      <p className="admin-alert" style={{ marginTop: 24 }}>
        还没有执行数据库迁移 <b>016_etransfer_and_notify.sql</b>。在 Supabase 的 SQL Editor 里运行它，这一页才能用。
      </p>
    );
  }

  return (
    <div className="et-admin">
      {msg && <p className={msg.ok ? "notice-box" : "admin-alert"} role="status">{msg.text}</p>}

      {/* ---------------- 设置 ---------------- */}
      <section className="et-admin-settings">
        <div className="et-admin-card">
          <h2>对顾客开放</h2>
          <p className="admin-sub">
            {props.enabled
              ? "已开放：所有顾客在下单页都能选 e-Transfer。"
              : "未开放：只有管理员账号在下单页能看到 e-Transfer（标着「测试中」），顾客看不到。"}
          </p>
          <ConfirmButton disabled={busy !== null} danger={props.enabled}
            label={props.enabled ? "关闭 e-Transfer" : "对顾客开放"}
            confirmLabel={props.enabled ? "确定关闭？" : "确定开放？"}
            onConfirm={() => run("enable", { action: "set_enabled", enabled: !props.enabled }, props.enabled ? "已关闭" : "已对顾客开放")} />
        </div>

        <div className="et-admin-card">
          <h2>收款邮箱（Gmail）</h2>
          {!props.gmail.configured ? (
            <p className="admin-sub">还没有授权：在 Vercel 填好 GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET / GMAIL_REFRESH_TOKEN 并重新部署。</p>
          ) : (
            <p className="admin-sub">
              {props.gmail.lastError
                ? <span className="et-bad">读取失败：{props.gmail.lastError}</span>
                : <>已授权 · 上次读取 {when(props.gmail.lastSyncAt)}</>}
            </p>
          )}
          <button type="button" className="admin-btn" disabled={busy !== null || !props.gmail.configured}
            onClick={() => run("sync", { action: "sync" }, (r) =>
              `读到 ${r.read} 封新邮件：自动确认 ${r.matched}，待处理 ${r.review}，其他汇款 ${r.ignored ?? 0}，非到账邮件 ${r.rejected}` +
              (Number(r.expired) > 0 ? `；释放过期订单 ${r.expired} 张` : "") + (r.error ? `。出错：${r.error}` : ""))}>
            {busy === "sync" ? "读取中…" : "现在读一次"}
          </button>
        </div>

        <div className="et-admin-card">
          <h2>Telegram 通知</h2>
          {!props.telegram.configured ? (
            <p className="admin-sub">还没配置：在 Vercel 填好 TELEGRAM_BOT_TOKEN 并重新部署。在那之前，通知会发到管理员邮箱。</p>
          ) : props.telegram.chatId ? (
            <p className="admin-sub">已接通（chat id {props.telegram.chatId}）。付款成功、需要手动处理的转账会推送到这里（待付款的单不推）。</p>
          ) : (
            <p className="admin-sub">bot 已配置，还没选发到哪个聊天。先在 Telegram 里给 bot 发一句话（或把它拉进群发一句），再点「检测」。</p>
          )}
          <div className="et-admin-actions">
            <button type="button" className="admin-btn" disabled={busy !== null || !props.telegram.configured}
              onClick={async () => {
                const r = await run("detect", { action: "telegram_detect" }, (x) =>
                  (x.chats as unknown[]).length
                    ? `bot 最近收到 ${x.updates} 条消息，找到下面这些聊天，选一个保存`
                    : `bot 最近收到 ${x.updates} 条消息，没认出聊天。先在群里 @bot 说一句，马上再点检测；还不行就用下面手动填`);
                if (r.ok) setChats((r.chats as { id: string; title: string }[]) ?? []);
              }}>
              检测聊天
            </button>
            {props.telegram.chatId && (
              <button type="button" className="admin-btn" disabled={busy !== null}
                onClick={() => run("tgtest", { action: "telegram_test" }, "测试通知已发出，去 Telegram 看看")}>
                发一条测试
              </button>
            )}
          </div>
          {chats && chats.length > 0 && (
            <ul className="et-chat-list">
              {chats.map((c) => (
                <li key={c.id}>
                  <span>{c.title} · {c.id}</span>
                  <button type="button" className="link-btn" disabled={busy !== null}
                    onClick={() => run("tgsave", { action: "telegram_save", chatId: c.id }, "已保存，并发了一条确认消息")}>
                    用这个
                  </button>
                </li>
              ))}
            </ul>
          )}
          {props.telegram.configured && (
            <form className="et-admin-actions" onSubmit={(e) => {
              e.preventDefault();
              void run("tgsave", { action: "telegram_save", chatId: manualChat.trim() }, "已保存，并发了一条确认消息");
            }}>
              <input className="field" style={{ flex: 1, minWidth: 140 }} value={manualChat} inputMode="numeric"
                placeholder="手动填 chat id，群是 -100 开头"
                onChange={(e) => setManualChat(e.target.value.replace(/[^\d-]/g, ""))} />
              <button type="submit" className="admin-btn" disabled={busy !== null || !/^-?\d+$/.test(manualChat.trim())}>保存</button>
            </form>
          )}
        </div>
      </section>

      {/* ---------------- 待处理的到账 ---------------- */}
      <h2 className="et-admin-h">待处理的到账 {props.review.length > 0 && <span className="pill pill-warn">{props.review.length}</span>}</h2>
      {props.review.length === 0 ? (
        <p className="admin-sub">没有需要处理的转账。</p>
      ) : (
        <div className="table-scroll">
          <table className="admin-table" style={{ minWidth: 860 }}>
            <thead><tr><th>到账</th><th>转账人</th><th>备注</th><th>为什么没自动确认</th><th>对应订单</th><th /></tr></thead>
            <tbody>
              {props.review.map((r) => {
                const chosen = pick[r.id] ?? r.suggested?.id ?? "";
                return (
                  <tr key={r.id}>
                    <td><b>{money(r.amount_cents)}</b><div className="et-sub">{when(r.received_at)}</div></td>
                    <td>{r.sender_name ?? "?"}<div className="et-sub">{r.reference}</div></td>
                    <td>{r.message ?? <span className="et-sub">（没写）</span>}</td>
                    <td className="et-sub">{r.match_note}</td>
                    <td>
                      <select className="field" value={chosen} onChange={(e) => setPick({ ...pick, [r.id]: e.target.value })}>
                        <option value="">选择订单…</option>
                        {props.candidates.map((o) => (
                          <option key={o.id} value={o.id}>
                            #{shortOrderNo(o.order_no)} · {o.contact_name} · {money(o.etransfer_amount_cents ?? o.total_cents)}
                            {o.status !== "pending" ? "（已过期）" : ""}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="et-row-actions">
                      <ConfirmButton disabled={busy !== null || !chosen} label="确认收款" confirmLabel="确定？"
                        onConfirm={() => run(`c-${r.id}`, { action: "confirm_receipt", receiptId: r.id, orderId: chosen },
                          (x) => x.late ? "已确认。注意：这单已过期，名额释放过，请核对产能" : "已确认，顾客会收到确认邮件")} />
                      <button type="button" className="link-btn" disabled={busy !== null}
                        onClick={() => run(`i-${r.id}`, { action: "ignore_receipt", receiptId: r.id }, "已忽略")}>
                        忽略
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ---------------- 等待付款的订单 ---------------- */}
      <h2 className="et-admin-h">等待付款的订单</h2>
      {props.awaiting.length === 0 ? (
        <p className="admin-sub">现在没有待付款的 e-Transfer 订单。</p>
      ) : (
        <div className="table-scroll">
          <table className="admin-table" style={{ minWidth: 760 }}>
            <thead><tr><th>订单</th><th>顾客</th><th className="num">应转金额</th><th>付款截止</th><th /></tr></thead>
            <tbody>
              {props.awaiting.map((o) => (
                <tr key={o.id}>
                  <td><b>{shortOrderNo(o.order_no)}</b><div className="et-sub">{o.order_no}</div></td>
                  <td>{o.contact_name}<div className="et-sub">{o.contact_phone}</div></td>
                  <td className="num"><b>{money(o.etransfer_amount_cents ?? o.total_cents)}</b></td>
                  <td>{when(o.expires_at)}</td>
                  <td className="et-row-actions">
                    <ConfirmButton disabled={busy !== null} label="手动确认收款" confirmLabel="确定已收到？"
                      onConfirm={() => run(`o-${o.id}`, { action: "confirm_order", orderId: o.id }, "已确认，顾客会收到确认邮件")} />
                    <ConfirmButton disabled={busy !== null} danger label="取消订单" confirmLabel="确定取消？"
                      onConfirm={() => run(`x-${o.id}`, { action: "cancel_order", orderId: o.id }, "已取消，名额已释放")} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ---------------- 最近处理过的 ---------------- */}
      <h2 className="et-admin-h">最近的到账记录</h2>
      {props.recent.length === 0 ? (
        <p className="admin-sub">还没有记录。</p>
      ) : (
        <div className="table-scroll">
          <table className="admin-table" style={{ minWidth: 760 }}>
            <thead><tr><th>到账</th><th>转账人</th><th>备注</th><th>结果</th><th>说明</th></tr></thead>
            <tbody>
              {props.recent.map((r) => (
                <tr key={r.id}>
                  <td><b>{money(r.amount_cents)}</b><div className="et-sub">{when(r.received_at)}</div></td>
                  <td>{r.sender_name ?? "?"}<div className="et-sub">{r.reference}</div></td>
                  <td>{r.message ?? <span className="et-sub">（没写）</span>}</td>
                  <td>
                    <span className={`pill ${r.status === "matched" ? "pill-paid" : r.status === "rejected" ? "pill-warn" : "pill-quiet"}`}>
                      {STATUS[r.status] ?? r.status}
                    </span>
                    {r.order && <div className="et-sub">订单 {shortOrderNo(r.order.order_no)}</div>}
                  </td>
                  <td className="et-sub">{r.match_note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ---------------- 和订单无关的其他汇款（默认收起） ---------------- */}
      {props.others.length > 0 && (
        <details className="order-subgroup">
          <summary>其他汇款 {props.others.length} 笔（和待付款订单对不上，没有提醒）</summary>
          <p className="admin-sub" style={{ margin: "4px 0 10px" }}>
            如果顾客转错了金额又没写订单号，会落在这里。找到了就选订单点确认。
          </p>
          <div className="table-scroll">
            <table className="admin-table" style={{ minWidth: 760 }}>
              <thead><tr><th>到账</th><th>转账人</th><th>备注</th><th>对应订单</th><th /></tr></thead>
              <tbody>
                {props.others.map((r) => {
                  const chosen = pick[r.id] ?? "";
                  return (
                    <tr key={r.id}>
                      <td><b>{money(r.amount_cents)}</b><div className="et-sub">{when(r.received_at)}</div></td>
                      <td>{r.sender_name ?? "?"}<div className="et-sub">{r.reference}</div></td>
                      <td>{r.message ?? <span className="et-sub">（没写）</span>}</td>
                      <td>
                        <select className="field" value={chosen} onChange={(e) => setPick({ ...pick, [r.id]: e.target.value })}>
                          <option value="">选择订单…</option>
                          {props.candidates.map((o) => (
                            <option key={o.id} value={o.id}>
                              #{shortOrderNo(o.order_no)} · {o.contact_name} · {money(o.etransfer_amount_cents ?? o.total_cents)}
                              {o.status !== "pending" ? "（已过期）" : ""}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="et-row-actions">
                        <ConfirmButton disabled={busy !== null || !chosen} label="确认收款" confirmLabel="确定？"
                          onConfirm={() => run(`c-${r.id}`, { action: "confirm_receipt", receiptId: r.id, orderId: chosen },
                            (x) => x.late ? "已确认。注意：这单已过期，名额释放过，请核对产能" : "已确认，顾客会收到确认邮件")} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
