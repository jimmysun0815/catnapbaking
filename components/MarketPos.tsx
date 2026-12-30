"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { formatCents } from "@/lib/money";
import { marketTotal, type MarketEvent, type MarketMethod } from "@/lib/market";

type PosFlavour = { id: string; name: string; /** 还剩几块；没填带货数量时为 null */ left: number | null };

/** 加元字符串 → 分。空或不合法返回 null */
function toCents(s: string): number | null {
  if (!s.trim()) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

/** 常见的付现金额：正好、凑到 $5 / $10 / $20 / $50 / $100 */
function cashOptions(total: number): number[] {
  const up = [500, 1000, 2000, 5000, 10000].map((n) => Math.ceil(total / n) * n);
  return [...new Set([total, ...up])].sort((a, b) => a - b).slice(0, 6);
}

/**
 * 现场收银。点口味 → 看总价 → 选收款方式 → 收到钱 → 自动清空接待下一位。
 */
export function MarketPos({ event, flavours, etransferEmail, etransferPayee }: {
  event: MarketEvent; flavours: PosFlavour[]; etransferEmail: string; etransferPayee: string;
}) {
  const router = useRouter();
  const [qty, setQty] = useState<Record<string, number>>({});
  const [custom, setCustom] = useState<string | null>(null);
  const [method, setMethod] = useState<MarketMethod | null>(null);
  const [cash, setCash] = useState<number | null>(null);
  const [qr, setQr] = useState<{ id: string; image: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // 这一笔的编号。断网后原样重试用同一个，服务端只会记一次
  const saleId = useRef<string | null>(null);

  const cookies = Object.values(qty).reduce((a, b) => a + b, 0);
  const customCents = custom === null ? null : toCents(custom);
  const total = customCents ?? marketTotal(event, cookies);
  const badCustom = custom !== null && customCents === null;

  function edit(fn: () => void) {
    saleId.current = null;
    setErr(null);
    setDone(null);
    fn();
  }

  function clear(message: string | null) {
    saleId.current = null;
    setQty({}); setCustom(null); setMethod(null); setCash(null); setQr(null); setErr(null);
    setDone(message);
    router.refresh();
  }

  async function submit(m: MarketMethod) {
    setBusy(true);
    setErr(null);
    saleId.current ??= crypto.randomUUID();
    try {
      const res = await fetch("/api/admin/market/sales", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: saleId.current, eventId: event.id, method: m,
          items: Object.entries(qty).filter(([, n]) => n > 0).map(([flavour_id, count]) => ({ flavour_id, count })),
          ...(customCents !== null ? { totalCents: customCents } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        // 服务端明确说没记上，下次重试算新的一笔
        saleId.current = null;
        setErr(data.error ?? "没有记上，请重试");
      } else if (data.status === "void") {
        // 上次生成付款码失败，那一笔已经作废
        saleId.current = null;
        setErr("上次的付款码没有生成成功，请再点一次。");
      } else if (data.qr) {
        setQr({ id: data.id, image: data.qr });
      } else {
        clear(`已记录 ${formatCents(total)} · ${cookies} 块`);
      }
    } catch {
      setErr("网络断了，还不确定有没有记上。请直接再点一次，不会重复记。");
    } finally {
      setBusy(false);
    }
  }

  // 顾客扫码以后，每 3 秒看一次到账没有
  useEffect(() => {
    if (!qr) return;
    let stop = false;
    const timer = setInterval(async () => {
      try {
        const res = await fetch("/api/admin/market/sales", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: qr.id, action: "check" }),
        });
        const data = await res.json();
        if (stop || !res.ok) return;
        if (data.status === "paid") clear(`顾客付款成功 ${formatCents(total)} · ${cookies} 块`);
        if (data.status === "void") { setQr(null); saleId.current = null; setErr("付款码过期了，请重新生成。"); }
      } catch { /* 网络抖一下，下一轮再查 */ }
    }, 3000);
    return () => { stop = true; clearInterval(timer); };
    // 出码以后购物车是锁住的，total 和 cookies 不会变
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qr]);

  async function cancelQr() {
    if (!qr) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/admin/market/sales", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: qr.id, action: "void" }),
      });
      const data = await res.json();
      if (!res.ok) { setErr(data.error ?? "取消失败"); return; }
      setQr(null);
      setMethod(null);
      saleId.current = null;
      router.refresh();
    } catch {
      setErr("网络断了，付款码还没取消，请再点一次。");
    } finally {
      setBusy(false);
    }
  }

  if (method) {
    return (
      <div className="mk-pos mk-pay">
        <div>
          <p>{cookies} 块 · 应收</p>
          <div className="mk-pay-amount">{formatCents(total)}</div>
        </div>

        {method === "cash" && (
          <>
            <p>顾客给了多少？</p>
            <div className="mk-cash">
              {cashOptions(total).map((n) => (
                <button key={n} type="button" className={cash === n ? "is-on" : ""} onClick={() => setCash(n)}>
                  {n === total ? "正好" : formatCents(n)}
                </button>
              ))}
            </div>
            {cash !== null && <p className="mk-email">找零 {formatCents(cash - total)}</p>}
          </>
        )}
        {method === "etransfer" && (
          <>
            <p>请顾客转到</p>
            <p className="mk-email">{etransferEmail}</p>
            <p>收款人显示 {etransferPayee}<br />看到到账通知后再点「已收款」</p>
          </>
        )}
        {method === "card_tap" && (
          <p>打开手机上的 Stripe App，输入 {formatCents(total)}，<br />让顾客碰卡或碰手机。显示成功后回来点「已收款」。</p>
        )}
        {method === "card_qr" && qr && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr.image} alt="付款二维码" width={640} height={640} />
            <p>顾客用手机相机扫码付款<br />付好后这里会自动记录，不用点</p>
          </>
        )}

        {err && <p className="mk-err" role="alert">{err}</p>}
        {!qr && (
          <button type="button" className="mk-big mk-big-go" disabled={busy} onClick={() => submit(method)}>
            {busy ? "处理中…" : method === "card_qr" ? (err ? "重新生成付款码" : "生成付款码") : "已收款"}
          </button>
        )}
        <button type="button" className="mk-big mk-big-quiet" disabled={busy}
          onClick={qr ? cancelQr : () => { setMethod(null); setCash(null); setErr(null); saleId.current = null; }}>
          {qr ? "取消这个付款码" : "返回"}
        </button>
      </div>
    );
  }

  const blocked = cookies === 0 || badCustom;
  const pick = (m: MarketMethod) => { setDone(null); setErr(null); setMethod(m); if (m === "card_qr") submit(m); };

  return (
    <div className="mk-pos">
      {done && <p className="mk-ok" role="status">✓ {done}</p>}
      {flavours.map((f) => {
        const n = qty[f.id] ?? 0;
        const left = f.left === null ? null : f.left - n;
        return (
          <div className="mk-flavour" key={f.id}>
            <div>
              <strong>{f.name}</strong>
              {left !== null && (
                <small className={left <= 0 ? "is-out" : ""}>
                  {left >= 0 ? `还剩 ${left} 块` : `比带来的多了 ${-left} 块`}
                </small>
              )}
            </div>
            <div className="mk-step">
              <button type="button" aria-label={`减少${f.name}`} disabled={n === 0}
                onClick={() => edit(() => setQty((q) => ({ ...q, [f.id]: Math.max(0, (q[f.id] ?? 0) - 1) })))}>−</button>
              <output>{n}</output>
              <button type="button" aria-label={`增加${f.name}`}
                onClick={() => edit(() => setQty((q) => ({ ...q, [f.id]: (q[f.id] ?? 0) + 1 })))}>+</button>
            </div>
          </div>
        );
      })}

      <div className="mk-total">
        <span>
          {cookies} 块{" "}
          <button type="button" className="link-btn"
            onClick={() => edit(() => setCustom((c) => (c === null ? (total / 100).toFixed(2) : null)))}>
            {custom === null ? "改总价" : "恢复原价"}
          </button>
        </span>
        <b>{formatCents(total)}</b>
      </div>
      {custom !== null && (
        <input className="field" inputMode="decimal" aria-label="总价（加元）" value={custom}
          onChange={(e) => edit(() => setCustom(e.target.value))} />
      )}
      {badCustom && <p className="mk-err">总价要填数字，比如 10 或 3.5</p>}

      <div className="mk-methods">
        <button type="button" className="mk-big" disabled={blocked} onClick={() => pick("card_tap")}>刷卡<small>Stripe App 碰卡</small></button>
        <button type="button" className="mk-big" disabled={blocked || total < 50} onClick={() => pick("card_qr")}>刷卡<small>顾客扫码付</small></button>
        <button type="button" className="mk-big" disabled={blocked} onClick={() => pick("cash")}>现金</button>
        <button type="button" className="mk-big" disabled={blocked} onClick={() => pick("etransfer")}>e-Transfer</button>
      </div>
    </div>
  );
}
