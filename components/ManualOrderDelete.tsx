"use client";

import { useRouter } from "next/navigation";
import { DeleteButton } from "./DeleteButton";

/** 订单页里手动单的删除按钮。删完刷新页面，批次的成交数和产能跟着变 */
export function ManualOrderDelete({ id }: { id: string }) {
  const router = useRouter();
  return <DeleteButton endpoint="/api/admin/orders" id={id} label="删除订单" onDone={() => router.refresh()} />;
}
