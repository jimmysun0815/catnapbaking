import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { serviceClient } from "@/lib/supabase";
import { isAdminRequest } from "@/lib/admin-guard";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

/**
 * 生成二维码图片供下载。
 *
 * 印在包装盒上的码，几个参数不能将就：
 *   - 纠错等级 H（可恢复 30%）。盒子会沾油、折角、磨损，等级低了扫不出来
 *   - 必须留白边（quiet zone）。紧贴边框的码扫描器识别不了，这是最常见的翻车点
 *   - 默认给 SVG：矢量，印刷放多大都不糊。PNG 只适合临时发给别人看
 */
export async function GET(req: Request) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const url = new URL(req.url);
  const code = url.searchParams.get("code")?.trim();
  const format = url.searchParams.get("format") === "png" ? "png" : "svg";
  const size = Math.min(Math.max(parseInt(url.searchParams.get("size") ?? "1024", 10) || 1024, 256), 4096);

  if (!code) return NextResponse.json({ error: "缺少 code" }, { status: 400 });

  // 确认码真的存在，避免印了个指向死链的二维码
  const db = serviceClient();
  if (db) {
    const { data } = await db.from("qr_codes").select("id").eq("code", code.toLowerCase()).maybeSingle();
    if (!data) return NextResponse.json({ error: "这个短码不存在" }, { status: 404 });
  }

  const target = `${SITE_URL}/q/${code.toLowerCase()}`;
  const opts = {
    errorCorrectionLevel: "H" as const,
    margin: 4,                                   // 4 个模块宽，规范要求的最小白边
    color: { dark: "#33241E", light: "#FFFFFF" },  // 用品牌深棕，不用纯黑
  };

  const filename = `qr-${code.toLowerCase()}.${format}`;

  if (format === "png") {
    const buf = await QRCode.toBuffer(target, { ...opts, type: "png", width: size });
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "content-type": "image/png",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "no-store",
      },
    });
  }

  const svg = await QRCode.toString(target, { ...opts, type: "svg", width: size });
  return new NextResponse(svg, {
    headers: {
      "content-type": "image/svg+xml",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}
