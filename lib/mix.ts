import type { Batch, Flavour, MixPart } from "./types";

/**
 * 这一期能选的口味，以及混装怎么分。下单页和结账接口都用这里，口径只有一份。
 *
 * 能选的口味 = 批次勾选的口味；批次一个都没勾时退回全部上架口味，不至于没法下单。
 * 混装是口味库里标了 is_mix 的口味：一盒里按这一期其他口味平分。
 * 其他口味不到两种时混装没有意义，不提供。
 */
export function offeredFlavours(batch: Pick<Batch, "flavour_ids">, all: Flavour[]): Flavour[] {
  const inBatch = all.filter((f) => batch.flavour_ids.includes(f.id));
  const pool = inBatch.length ? inBatch : all;
  const plain = pool.filter((f) => !f.is_mix);
  return plain.length >= 2 ? pool : plain;
}

/** 混装由哪几种口味组成 */
export function mixComponents(offered: Flavour[]): Flavour[] {
  return offered.filter((f) => !f.is_mix);
}

/** 一盒 cookieCount 块平分给各口味，除不尽的余数从排在前面的口味开始各加一块 */
export function splitMix(cookieCount: number, components: Flavour[]): MixPart[] {
  if (components.length === 0) return [];
  const base = Math.floor(cookieCount / components.length);
  const extra = cookieCount % components.length;
  return components.map((f, i) => ({
    flavour_id: f.id, name_zh: f.name_zh, name_en: f.name_en,
    count: base + (i < extra ? 1 : 0),
  }));
}

/** 「经典巧克力曲奇 6 块 + 抹茶白巧 6 块」 */
export function mixLabel(parts: MixPart[], locale: "zh" | "en" = "zh"): string {
  return parts
    .map((p) => locale === "zh" ? `${p.name_zh} ${p.count} 块` : `${p.count} ${p.name_en}`)
    .join(locale === "zh" ? " + " : " + ");
}

/** 下单页一行的标识：规格 + 口味。价格表和购物车都按它索引 */
export const lineKey = (variantId: string, flavourId = "") => `${variantId}|${flavourId}`;
