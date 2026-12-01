"use client";

import { useEffect } from "react";
import { CART_KEY_PREFIX } from "./OrderForm";

/** 付款成功后清掉下单页的草稿，下次进来是一张干净的表单 */
export function ClearCart() {
  useEffect(() => {
    try {
      for (const k of Object.keys(sessionStorage)) {
        if (k.startsWith(CART_KEY_PREFIX)) sessionStorage.removeItem(k);
      }
    } catch { /* sessionStorage 不可用时无事可做 */ }
  }, []);
  return null;
}
