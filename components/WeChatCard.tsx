"use client";

import { useEffect, useState } from "react";
import type { Locale } from "@/lib/types";

/**
 * 付款成功页的「添加不太甜研究所的微信」。
 *
 * 微信不对外开放「直接跳到加某个人为好友」的链接，网页能做到的最好是：
 *   手机浏览器：复制微信号 + 唤起微信 App，顾客在微信里粘贴搜索
 *   微信里打开的网页：长按二维码直接识别添加（这时不需要再唤起微信）
 *   电脑：用手机扫屏幕上的二维码
 */
export function WeChatCard({
  wechatId, qrUrl, locale, bare = false,
}: {
  wechatId: string | null; qrUrl: string | null; locale: Locale;
  /** 首页用：标题和说明由外面的区块写，卡片只放微信号和二维码 */
  bare?: boolean;
}) {
  const zh = locale === "zh";
  // 先按电脑渲染，挂载后再判断设备，服务端和浏览器首屏才一致
  const [env, setEnv] = useState<"desktop" | "mobile" | "wechat">("desktop");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const ua = navigator.userAgent;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 设备只能在浏览器里判断
    setEnv(/MicroMessenger/i.test(ua) ? "wechat" : /iPhone|iPad|iPod|Android|Mobile/i.test(ua) ? "mobile" : "desktop");
  }, []);

  if (!wechatId && !qrUrl) return null;

  async function copy(): Promise<boolean> {
    if (!wechatId) return false;
    try {
      await navigator.clipboard.writeText(wechatId);
      setCopied(true);
      return true;
    } catch {
      return false;
    }
  }

  async function copyAndOpen() {
    await copy();
    // 唤起微信 App。没装微信时浏览器什么也不做，微信号已经复制好了，不受影响
    window.location.href = "weixin://";
  }

  return (
    <section className={`wechat-card ${bare ? "wechat-card-bare" : ""}`}>
      {!bare && <h2>{zh ? "添加不太甜研究所的微信" : "Add Cat Nap Baking on WeChat"}</h2>}
      {!bare && (
        <p>
          {zh
            ? "如需调整取货时间或咨询订单，可通过微信与我们联系。"
            : "For pickup changes or questions about your order, reach us on WeChat."}
        </p>
      )}

      {/* 微信号放上面：手机上最常用的是复制微信号去搜，二维码作为补充 */}
      {wechatId && (
        <div className="wechat-id">
          <span>{zh ? "微信号" : "WeChat ID"}</span>
          <b>{wechatId}</b>
          <button type="button" className="link-btn" onClick={copy}>
            {copied ? (zh ? "已复制" : "Copied") : (zh ? "复制" : "Copy")}
          </button>
        </div>
      )}

      {wechatId && env === "mobile" && (
        <button type="button" className="order-button wechat-open" onClick={copyAndOpen}>
          {zh ? "复制微信号，打开微信" : "Copy ID and open WeChat"}
        </button>
      )}
      {wechatId && env === "mobile" && (
        <p className="wechat-hint">
          {copied
            ? (zh ? "微信号已复制。在微信里点右上角「+」→「添加朋友」，粘贴搜索即可。" : "ID copied. In WeChat tap + → Add Contacts, then paste.")
            : (zh ? "打开后在「添加朋友」里粘贴搜索" : "Then paste it in Add Contacts")}
        </p>
      )}

      {qrUrl && (
        // 二维码来自后台上传的存储桶，不走 next/image 的域名白名单
        // eslint-disable-next-line @next/next/no-img-element
        <img src={qrUrl} alt={zh ? "微信二维码" : "WeChat QR code"} className="wechat-qr" />
      )}
      {qrUrl && (
        <p className="wechat-hint">
          {env === "wechat"
            ? (zh ? "长按二维码，识别后添加" : "Press and hold the code to add us")
            : env === "mobile"
              ? (zh ? "也可以截图，在微信「扫一扫」里从相册选取" : "Or screenshot it and scan from your album in WeChat")
              : (zh ? "用手机微信扫一扫" : "Scan with WeChat on your phone")}
        </p>
      )}
    </section>
  );
}
