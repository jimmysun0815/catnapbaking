-- 015_flavour_pricing_and_mix
-- 1. 同一个规格，不同口味可以卖不同的价（比如 12 个礼盒：经典 $46、抹茶 $50）
-- 2. 混装：口味库里标成「混装」的口味，一盒里按这一期勾选的口味平分（两个口味就是一半一半）
--
-- 没执行这个文件之前，网站照旧按规格统一定价、没有混装，不会报错。

-- ---------------------------------------------------------------- 按口味定价
-- 没有记录的口味按规格的常规价卖
create table if not exists public.variant_flavour_prices (
  variant_id  uuid not null references public.variants(id) on delete cascade,
  flavour_id  uuid not null references public.flavours(id) on delete cascade,
  price_cents int  not null check (price_cents >= 0),
  updated_at  timestamptz not null default now(),
  primary key (variant_id, flavour_id)
);

alter table public.variant_flavour_prices enable row level security;
drop policy if exists vfp_read on public.variant_flavour_prices;
create policy vfp_read on public.variant_flavour_prices for select using (true);

-- ---------------------------------------------------------------- 混装
alter table public.flavours
  add column if not exists is_mix boolean not null default false;

-- 混装那一盒里每种口味几块，下单时记下来。烘焙清单按它拆到各口味，
-- 之后改了这一期的口味也不影响已经下的单。
-- 格式：[{"flavour_id": "...", "name_zh": "...", "name_en": "...", "count": 6}, ...]
alter table public.order_items
  add column if not exists mix_split jsonb;

-- ---------------------------------------------------------------- 改价审计
-- 按口味改价也记一条，kind = 'flavour'，note 里写是哪个口味
alter table public.price_changes drop constraint if exists price_changes_kind_ck;
alter table public.price_changes
  add constraint price_changes_kind_ck check (kind in ('regular', 'sale', 'flavour'));
