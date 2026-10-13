import { cookies } from "next/headers";
import { COOKIE, decodeTouch } from "./attribution";

/**
 * 服务端读当前访客的归因，用于下单和留邮箱时打标。
 * 只在服务端用 —— cookie 是 httpOnly，客户端读不到。
 */
export type AttributionStamp = {
  attr_session_id: string | null;
  attr_first_channel: string | null;
  attr_last_channel: string | null;
  attr_qr_code_id: string | null;
};

export async function readAttribution(): Promise<AttributionStamp> {
  try {
    const jar = await cookies();
    const first = decodeTouch(jar.get(COOKIE.first)?.value);
    const last = decodeTouch(jar.get(COOKIE.last)?.value) ?? first;
    return {
      attr_session_id: jar.get(COOKIE.session)?.value ?? null,
      attr_first_channel: first?.channel ?? null,
      attr_last_channel: last?.channel ?? null,
      attr_qr_code_id: jar.get("cn_qr")?.value ?? null,
    };
  } catch {
    // 统计拿不到不该挡住下单，返回空值让流程继续
    return {
      attr_session_id: null, attr_first_channel: null,
      attr_last_channel: null, attr_qr_code_id: null,
    };
  }
}
