/**
 * 登录后跳回哪里由 URL 上的 next 决定，这个值是外人可以随便拼的。
 * 只放行站内路径：
 *   //evil.com      协议相对地址，会跳去别的站
 *   /\evil.com      有的浏览器把反斜杠当斜杠
 *   javascript:...  赋给 location.href 会直接执行脚本
 */
export function safeNext(next: string | null | undefined, fallback: string): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  return next;
}
