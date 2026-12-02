-- 011_catalogue_admin
-- 后台商品编辑系统需要的结构：规格促销价、商品主图、图片存储桶。
--
-- 促销价放在规格上，而不是另建一张「活动」表：
--   一个规格同一时间只会有一个促销价，放在同一行里读价格只要一次查询，
--   也不会出现两条活动时间重叠、不知道该用哪个的情况。
-- 起止时间留空表示不限：只填促销价就是「立刻开始，手动结束」。

alter table public.variants
  add column if not exists sale_price_cents int check (sale_price_cents >= 0),
  add column if not exists sale_starts_at   timestamptz,
  add column if not exists sale_ends_at     timestamptz;

alter table public.products
  add column if not exists image_url text;

-- 改价审计区分「改常规价」和「改促销价」，报表里才分得清是调价还是做活动
alter table public.price_changes
  add column if not exists kind text not null default 'regular';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'price_changes_kind_ck') then
    alter table public.price_changes
      add constraint price_changes_kind_ck check (kind in ('regular', 'sale'));
  end if;
end $$;

-- 商品和口味图片。公开可读（前台要直接展示）；
-- 写入只走服务端的 service key，不给浏览器任何上传权限，所以不需要额外的存储策略
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('catalogue', 'catalogue', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
