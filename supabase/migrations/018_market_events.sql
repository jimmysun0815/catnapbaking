-- 018_market_events
-- 线下活动（市集、义卖）的现场收银和销量记录。
--
-- 和网站订单分开存：订单按「批次 + 整盒 + 取货时间」设计，现场是单块零卖、当场拿走，
-- 混在一起会把批次产能和烘焙清单算乱。
--
-- 重复执行这个文件是安全的。

create table if not exists public.market_events (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,
  event_date         date not null,
  location           text not null default '',
  -- 单块价；满 bundle_qty 块按 bundle_price_cents 算（任选三块 $10）。bundle_qty 为空 = 没有组合价
  unit_price_cents   int not null check (unit_price_cents >= 0),
  bundle_qty         int check (bundle_qty >= 2),
  bundle_price_cents int check (bundle_price_cents >= 0),
  -- 捐出收入的百分之几，0 = 不捐
  donate_percent     int not null default 0 check (donate_percent between 0 and 100),
  donate_to          text not null default '',
  -- 每种口味带了几块：{"口味 id": 60}。没填的口味只记销量，不算剩余
  stock              jsonb not null default '{}'::jsonb,
  closed             boolean not null default false,
  created_at         timestamptz not null default now(),
  constraint market_bundle_ck check ((bundle_qty is null) = (bundle_price_cents is null))
);

create table if not exists public.market_sales (
  -- 由收银页生成：网络不好重复提交同一笔时，只会记一次
  id                 uuid primary key,
  event_id           uuid not null references public.market_events(id) on delete restrict,
  -- 成交时的快照：[{"flavour_id": "...", "name": "...", "count": 2}]
  items              jsonb not null,
  cookies            int not null check (cookies > 0),
  total_cents        int not null check (total_cents >= 0),
  -- card_tap 用 Stripe App 碰卡；card_qr 顾客扫码在自己手机上付
  method             text not null check (method in ('cash', 'etransfer', 'card_tap', 'card_qr')),
  -- pending 只有扫码付会出现：码出来了，钱还没到
  status             text not null default 'paid' check (status in ('pending', 'paid', 'void', 'refunded')),
  note               text,
  stripe_session_id  text unique,
  payment_intent_ref text,
  created_at         timestamptz not null default now()
);

create index if not exists market_sales_event_idx on public.market_sales (event_id, created_at desc);
create index if not exists market_sales_pi_idx on public.market_sales (payment_intent_ref)
  where payment_intent_ref is not null;

-- 只给服务端（service key）读写，不建任何 policy，前台一律看不到
alter table public.market_events enable row level security;
alter table public.market_sales  enable row level security;

-- 第一场：YMAA 慈善音乐会。价格和捐款比例按现场价目牌
insert into public.market_events
  (id, name, event_date, location, unit_price_cents, bundle_qty, bundle_price_cents, donate_percent, donate_to)
values
  ('a0270102-0000-4000-8000-000000000001', 'YMAA 慈善音乐会', '2027-01-02', 'Genesis Theatre, Delta',
   350, 3, 1000, 50, 'Make-A-Wish Canada')
on conflict (id) do nothing;
