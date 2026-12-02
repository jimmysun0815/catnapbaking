import type { NextConfig } from "next";

/**
 * 后台上传的商品图、口味图存在 Supabase Storage 的公开桶里。
 * next/image 只加载白名单里的域名，这里按环境变量把自己的 Supabase 项目放进去。
 * 没配 Supabase（演示模式）时列表为空，图片都是代码里自带的本地文件。
 */
const supabaseHost = (() => {
  try {
    return process.env.NEXT_PUBLIC_SUPABASE_URL
      ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname
      : null;
  } catch {
    return null;
  }
})();

const nextConfig: NextConfig = {
  images: {
    remotePatterns: supabaseHost
      ? [{ protocol: "https", hostname: supabaseHost, pathname: "/storage/v1/object/public/**" }]
      : [],
  },
};

export default nextConfig;
