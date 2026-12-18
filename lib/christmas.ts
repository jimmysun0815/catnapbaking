import { beforeClose } from "./batch-link";

/**
 * 圣诞首页：开放中的批次里有圣诞那一批、并且还没截单时，首页最上面换成圣诞头图。
 * 圣诞批次截单（或被关掉）以后自动换回常驻首页，不用再改代码。
 *
 * 认批次靠名字：中文名带「圣诞」，或英文名带 Christmas / Xmas。
 */
export function isChristmasBatch(b: { name_zh: string; name_en: string }): boolean {
  return b.name_zh.includes("圣诞") || /christmas|xmas/i.test(b.name_en);
}

export function findChristmasBatch<T extends { name_zh: string; name_en: string; status: string; closes_at: string }>(
  batches: T[],
): T | null {
  return batches.find((b) => b.status === "open" && isChristmasBatch(b) && beforeClose(b)) ?? null;
}
