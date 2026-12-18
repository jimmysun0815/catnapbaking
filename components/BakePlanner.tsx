"use client";

import { useMemo, useSyncExternalStore } from "react";
import { COOKIES_PER_PORTION, EGG_GRAMS, type Recipe } from "@/lib/recipes";

/** 装盒的一行：规格 + 口味。parts 是一盒里每种口味几块（非混装就一项） */
export type BakeLine = {
  key: string;
  label: string;
  sub?: string;
  ordered: number;
  parts: { flavourId: string; count: number }[];
};

export type BakeFlavour = { id: string; name: string; recipe: Recipe | null };

/**
 * 烘焙清单的交互部分。盒数可以手动加减，只影响这一页算出来的配料，不改订单。
 * 调整存在这台手机的浏览器里（按批次分开），刷新不会丢。
 */
export function BakePlanner({ batchId, lines, flavours }: {
  batchId: string; lines: BakeLine[]; flavours: BakeFlavour[];
}) {
  const storeKey = `bake-adjust:${batchId}`;
  const raw = useSyncExternalStore(subscribe, () => readStore(storeKey), () => "{}");
  const adjust = useMemo<Record<string, number>>(() => {
    try {
      const v = JSON.parse(raw);
      return v && typeof v === "object" ? v : {};
    } catch { return {}; } // 存坏了就当没调过
  }, [raw]);

  const save = (next: Record<string, number>) => {
    try {
      if (Object.keys(next).length) localStorage.setItem(storeKey, JSON.stringify(next));
      else localStorage.removeItem(storeKey);
    } catch { /* 无痕模式存不了 */ }
    window.dispatchEvent(new Event(CHANGE));
  };

  const boxesOf = (l: BakeLine) => adjust[l.key] ?? l.ordered;
  const setBoxes = (l: BakeLine, n: number) => {
    const next = { ...adjust };
    const v = Math.max(0, n);
    if (v === l.ordered) delete next[l.key];
    else next[l.key] = v;
    save(next);
  };

  const totalBoxes = lines.reduce((s, l) => s + boxesOf(l), 0);
  const orderedBoxes = lines.reduce((s, l) => s + l.ordered, 0);
  const adjusted = lines.some((l) => boxesOf(l) !== l.ordered);

  // 每种口味要烤几块：整盒的直接算，混装按配比拆回去
  const cookies = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of lines) {
      const b = adjust[l.key] ?? l.ordered;
      for (const p of l.parts) m.set(p.flavourId, (m.get(p.flavourId) ?? 0) + b * p.count);
    }
    return m;
  }, [lines, adjust]);

  // 有订单或调过的行放前面，0 盒的放进「其他规格」
  const active = lines.filter((l) => l.ordered > 0 || boxesOf(l) > 0);
  const idle = lines.filter((l) => l.ordered === 0 && boxesOf(l) === 0);

  const row = (l: BakeLine) => {
    const b = boxesOf(l);
    return (
      <div key={l.key} className={`bake-line ${b === 0 ? "is-zero" : ""}`}>
        <div className="bake-line-name">
          <strong>{l.label}</strong>
          {l.sub && <small>{l.sub}</small>}
          {b !== l.ordered && <small className="bake-line-was">订单 {l.ordered} 盒</small>}
        </div>
        <div className="bake-stepper">
          <button type="button" aria-label="减一盒" onClick={() => setBoxes(l, b - 1)} disabled={b === 0}>−</button>
          <output>{b}</output>
          <button type="button" aria-label="加一盒" onClick={() => setBoxes(l, b + 1)}>+</button>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="bake-total">
        <span>一共</span>
        <strong>{totalBoxes}</strong>
        <span>盒</span>
        {adjusted && (
          <div className="bake-total-note">
            订单 {orderedBoxes} 盒，已手动调整
            <button type="button" onClick={() => save({})}>恢复成订单数</button>
          </div>
        )}
      </div>

      <section className="bake-section">
        <h2>装盒</h2>
        <div className="bake-lines">{active.length ? active.map(row) : <p className="admin-sub">还没有订单。</p>}</div>
        {idle.length > 0 && (
          <details className="bake-more">
            <summary>其他规格（加盒数用）</summary>
            <div className="bake-lines">{idle.map(row)}</div>
          </details>
        )}
      </section>

      <section className="bake-section">
        <h2>配料</h2>
        <p className="admin-sub">一份 800 g 面团 = 一盒 12 块，已含损耗。点开看每样要多少。</p>
        <div className="bake-recipes">
          {flavours.map((f) => {
            const n = cookies.get(f.id) ?? 0;
            const portions = n / COOKIES_PER_PORTION;
            return (
              <details key={f.id} className="bake-recipe">
                <summary>
                  <span className="bake-recipe-name">{f.name}<small>{n} 块</small></span>
                  <span className="bake-recipe-portions"><strong>{fmtNum(portions)}</strong> 份</span>
                </summary>
                {f.recipe ? (
                  <ul className="bake-ingredients">
                    {f.recipe.ingredients.map((i) => {
                      const g = i.grams * portions;
                      return (
                        <li key={i.name}>
                          <span>{i.name}</span>
                          <b>
                            {fmtGrams(g)}<small> g</small>
                            {i.egg && g > 0 && <em>≈ {fmtNum(Math.round((g / EGG_GRAMS) * 2) / 2)} 个</em>}
                          </b>
                        </li>
                      );
                    })}
                    <li className="bake-ingredients-sum">
                      <span>面团合计</span>
                      <b>{fmtGrams(f.recipe.ingredients.reduce((s, i) => s + i.grams, 0) * portions)}<small> g</small></b>
                    </li>
                  </ul>
                ) : (
                  <p className="admin-sub">这个口味还没录配方（在 lib/recipes.ts 里加）。</p>
                )}
              </details>
            );
          })}
        </div>
      </section>
    </>
  );
}

const CHANGE = "bake-adjust-change";
function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(CHANGE, cb);
  return () => { window.removeEventListener("storage", cb); window.removeEventListener(CHANGE, cb); };
}
function readStore(key: string): string {
  try { return localStorage.getItem(key) ?? "{}"; } catch { return "{}"; }
}

/** 份数、鸡蛋个数：最多两位小数，不带多余的 0 */
function fmtNum(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/** 克数：10 g 以上取整，小料（盐、小苏打、香草精）留一位小数 */
function fmtGrams(g: number): string {
  if (g === 0) return "0";
  return g >= 10 ? Math.round(g).toLocaleString("zh-CN") : String(Math.round(g * 10) / 10);
}
