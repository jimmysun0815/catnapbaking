-- 012_wechat_contact
-- 付款成功后引导顾客加微信：微信号和二维码放在站点设置里，后台可改，换号不用改代码。
-- 两项都留空时前台不显示这一块。

alter table public.site_settings
  add column if not exists wechat_id      text,
  add column if not exists wechat_qr_url  text;
