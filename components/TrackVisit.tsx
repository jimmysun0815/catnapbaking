"use client";

import { useEffect } from "react";

/**
 * 访问上报触发器。
 *
 * 只在 middleware 置了 cn_track 标记时才发请求 —— 也就是新访客或来源变了。
 * 普通翻页什么都不做，所以一个访客一般只产生一次写入。
 *
 * 用 keepalive 是为了扫码后立刻跳走时请求也能发完。
 */
export function TrackVisit() {
  useEffect(() => {
    if (!document.cookie.includes("cn_track=")) return;

    fetch("/api/track", {
      method: "POST",
      headers: { "content-type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        path: location.pathname + location.search,
        referrer: document.referrer || null,
        locale: document.documentElement.lang || null,
      }),
    }).catch(() => {
      // 统计失败不该影响顾客，静默吞掉
    });
  }, []);

  return null;
}
