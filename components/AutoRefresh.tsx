"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** 每隔几秒刷新一次服务端数据，最多 times 次。用在「等付款确认」这类很快会变的页面 */
export function AutoRefresh({ everyMs = 2500, times = 8 }: { everyMs?: number; times?: number }) {
  const router = useRouter();
  useEffect(() => {
    let n = 0;
    const id = setInterval(() => {
      n += 1;
      router.refresh();
      if (n >= times) clearInterval(id);
    }, everyMs);
    return () => clearInterval(id);
  }, [router, everyMs, times]);
  return null;
}
