import { NextResponse } from "next/server";
import { serviceClient } from "@/lib/supabase";
import { isAdminRequest } from "@/lib/admin-guard";
import { fail } from "@/lib/admin-api";

/**
 * 商品和口味图片上传。
 *
 * 文件经由这个接口用 service key 写进 Supabase Storage 的 catalogue 桶，
 * 浏览器拿不到任何写权限。桶是公开可读的，返回的地址前台可以直接用。
 */
const BUCKET = "catalogue";
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
};

export async function POST(req: Request) {
  if (!(await isAdminRequest())) return fail("forbidden", 403);
  const db = serviceClient();
  if (!db) return fail("数据库未连接，演示模式下不能上传图片。", 503);

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return fail("没有收到图片", 400);

  // 扩展名按实际类型定，不信任文件名：防止把别的东西伪装成图片传上来
  const ext = TYPES[file.type];
  if (!ext) return fail("只支持 JPG、PNG、WebP 图片", 400);
  if (file.size > MAX_BYTES) return fail("图片不能超过 5MB，请压缩后再传", 400);

  const f = form?.get("folder");
  const folder = f === "flavours" || f === "settings" ? f : "products";
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;

  const { error } = await db.storage.from(BUCKET)
    .upload(path, Buffer.from(await file.arrayBuffer()), {
      contentType: file.type,
      // 文件名是随机的、内容不会变，可以让浏览器和 CDN 长期缓存
      cacheControl: "31536000",
    });
  if (error) {
    const missing = /bucket not found/i.test(error.message);
    return fail(missing
      ? "图片存储桶还没建，请先在 Supabase 执行 011_catalogue_admin.sql。"
      : `上传失败：${error.message}`);
  }

  const { data } = db.storage.from(BUCKET).getPublicUrl(path);
  return NextResponse.json({ ok: true, url: data.publicUrl });
}
