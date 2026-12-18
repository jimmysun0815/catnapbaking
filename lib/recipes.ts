/**
 * 和面配方。一份 = 800 g 面团 = 一盒 12 块的量（已经算进损耗），
 * 所以要几份 = 这个口味要烤的块数 ÷ 12，配料按份数直接乘。
 *
 * 按口味的 slug 对应；换配方、加新口味改这里。
 */

export const COOKIES_PER_PORTION = 12;

/** 一个鸡蛋按多少克算：配方里 74 g ≈ 1.3 个 */
export const EGG_GRAMS = 57;

export type Ingredient = { name: string; grams: number; egg?: boolean };
export type Recipe = { title: string; ingredients: Ingredient[] };

const CHOCOLATE: Recipe = {
  title: "巧克力",
  ingredients: [
    { name: "无盐黄油", grams: 151 },
    { name: "白砂糖", grams: 67 },
    { name: "浅色红糖", grams: 94 },
    { name: "香草精", grams: 6 },
    { name: "鸡蛋", grams: 74, egg: true },
    { name: "中筋面粉", grams: 255 },
    { name: "小苏打", grams: 4 },
    { name: "盐", grams: 2 },
    { name: "巧克力", grams: 147 },
  ],
};

const MATCHA: Recipe = {
  title: "抹茶",
  ingredients: [
    { name: "无盐黄油", grams: 162 },
    { name: "白砂糖", grams: 72 },
    { name: "浅色红糖", grams: 101 },
    { name: "香草精", grams: 6.5 },
    { name: "鸡蛋", grams: 79, egg: true },
    { name: "中筋面粉", grams: 251 },
    { name: "小苏打", grams: 4.3 },
    { name: "盐", grams: 2.2 },
    { name: "白巧克力", grams: 101 },
    { name: "抹茶粉", grams: 22 },
  ],
};

const BY_SLUG: Record<string, Recipe> = {
  "no-01-belgian-midnight": CHOCOLATE,
  "classic-chocolate-chip": CHOCOLATE,
  "uji-snow": MATCHA,
  "matcha-white-chocolate": MATCHA,
};

export function recipeFor(slug: string | null | undefined): Recipe | null {
  return slug ? BY_SLUG[slug] ?? null : null;
}
