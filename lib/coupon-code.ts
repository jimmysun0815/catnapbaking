/**
 * 把顾客输入的券码整理成库里的写法。前端（下单页）和服务端（预览、核销）共用。
 *
 * 中文输入法下常见的几种「看着一样、其实不一样」：
 *   - 全角字母和数字、全角横杠：ＸＭＡＳ－２０ → XMAS-20（NFKC 统一成半角）
 *   - 拼音上屏前带的分隔符和空格：x'mas、x m a s
 *   - 大小写：库里按 upper(code) 比较，这里也统一成大写
 * 券码只由字母、数字和横杠组成（见 lib/coupons.ts 的 generateCode），去掉空白和引号不会误伤。
 */
export function normalizeCouponCode(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/[\s'’‘`]/g, "")
    .replace(/[‐‑‒–—―－]/g, "-")
    .toUpperCase();
}
