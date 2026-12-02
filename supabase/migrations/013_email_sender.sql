-- 013_email_sender
-- 发件人名称和地址放进站点设置，后台可改，不用再去 Vercel 改环境变量、重新部署。
-- 留空时退回环境变量 EMAIL_FROM，再退回默认的「不太甜研究所 <orders@catnapbaking.com>」。
-- 发件邮箱的域名必须已在 Resend 验证过，否则所有邮件都会被拒。

alter table public.site_settings
  add column if not exists email_from_name    text,
  add column if not exists email_from_address text;
