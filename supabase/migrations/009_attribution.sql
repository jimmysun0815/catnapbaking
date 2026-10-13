-- 009_attribution
-- 流量来源统计。
--
-- 核心约束：二维码印在包装盒上，印了改不了。所以码本身只是个短标识，
-- 指向哪个页面存在数据库里，随时能改。盒子上的码永远不用重印。

-- ---------------------------------------------------------------
-- 二维码
-- ---------------------------------------------------------------
create table if not exists public.qr_codes (
  id          uuid primary key default gen_random_uuid(),
  code        text not null,                        -- URL 里的短码，如 b1
  label       text not null,                        -- 后台看的说明，如「6 个装盒底」
  target_path text not null default '/zh',          -- 跳到站内哪个路径
  active      boolean not null default true,
  scan_count  int  not null default 0,
  note        text,
  created_by  uuid references public.profiles(id),
  created_at  timestamptz not null default now()
);

-- 顾客不会照着大小写扫，统一按小写唯一
create unique index if not exists qr_codes_code_idx on public.qr_codes (lower(code));

-- ---------------------------------------------------------------
-- 访问：一个会话一行，不是一次浏览一行
-- ---------------------------------------------------------------
-- 按浏览计会写爆，而且「有多少人来过」比「翻了几页」更有用。
-- 同一会话重复访问只更新末触字段。
create table if not exists public.visits (
  id          uuid primary key default gen_random_uuid(),
  session_id  text not null,

  -- 首触：第一次怎么认识我们的。90 天内有效，决定获客归属
  first_channel    text not null,
  first_source     text,
  first_qr_code_id uuid references public.qr_codes(id),
  first_at         timestamptz not null default now(),

  -- 末触：这次怎么回来的。决定临门一脚归属
  last_channel     text not null,
  last_source      text,
  last_qr_code_id  uuid references public.qr_codes(id),
  last_at          timestamptz not null default now(),

  landing_path  text,
  referrer_host text,
  utm_source    text,
  utm_medium    text,
  utm_campaign  text,
  locale        text,
  created_at    timestamptz not null default now()
);

create unique index if not exists visits_session_idx on public.visits (session_id);
create index if not exists visits_first_at_idx  on public.visits (first_at desc);
create index if not exists visits_first_ch_idx  on public.visits (first_channel);
create index if not exists visits_last_ch_idx   on public.visits (last_channel);

-- ---------------------------------------------------------------
-- 把归因挂到订单和候补名单上
-- ---------------------------------------------------------------
-- 只统计流量没有意义，要能回答「二维码带来了多少钱」。
-- 注意 orders.channel 是销售渠道（web/wechat/b2b），和流量来源是两回事，
-- 不要混用，所以这里另开字段。
alter table public.orders
  add column if not exists attr_session_id    text,
  add column if not exists attr_first_channel text,
  add column if not exists attr_last_channel  text,
  add column if not exists attr_qr_code_id    uuid references public.qr_codes(id);

alter table public.waitlist
  add column if not exists attr_session_id    text,
  add column if not exists attr_first_channel text,
  add column if not exists attr_last_channel  text,
  add column if not exists attr_qr_code_id    uuid references public.qr_codes(id);

create index if not exists orders_attr_idx   on public.orders (attr_first_channel);
create index if not exists waitlist_attr_idx on public.waitlist (attr_first_channel);

-- ---------------------------------------------------------------
-- 扫码计数：加锁自增，并发扫同一个码不会丢数
-- ---------------------------------------------------------------
create or replace function public.qr_scan(p_code text)
returns table (ok boolean, target_path text, qr_id uuid)
language plpgsql volatile security definer set search_path = public as $$
declare q public.qr_codes;
begin
  select * into q from public.qr_codes
   where lower(code) = lower(trim(p_code)) and active for update;

  if q.id is null then
    return query select false, null::text, null::uuid; return;
  end if;

  update public.qr_codes set scan_count = scan_count + 1 where id = q.id;
  return query select true, q.target_path, q.id;
end;
$$;

-- ---------------------------------------------------------------
-- 权限：扫码要匿名可调（顾客没登录），其余只有后台能读
-- ---------------------------------------------------------------
alter table public.qr_codes enable row level security;
alter table public.visits   enable row level security;

drop policy if exists qr_codes_admin_read on public.qr_codes;
create policy qr_codes_admin_read on public.qr_codes
  for select using (public.is_admin());

drop policy if exists visits_admin_read on public.visits;
create policy visits_admin_read on public.visits
  for select using (public.is_admin());
