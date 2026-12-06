-- 016_etransfer_and_notify
-- Interac e-Transfer 自动对账 + Telegram 通知。
--
-- 执行前：迁移 014 的前置步骤（pg_cron、pg_net、vault 里的 cron_secret）要已经做过。
-- 重复执行这个文件是安全的。

-- ---------------------------------------------------------------- 订单
alter table public.orders
  -- e-Transfer 专属金额：应付金额减几分钱，让同时待付款的单金额互不相同，只凭金额就能认出是哪一单。
  -- 单独存一列：订单过期时优惠券归还会把 total_cents 重置成原价，过期后才到的钱就对不上了
  add column if not exists etransfer_amount_cents int,
  add column if not exists etransfer_cents_off   int not null default 0,
  -- 下单时的语言，确认邮件用。Stripe 的单从 metadata 里拿，e-Transfer 的单要事后确认，得存下来
  add column if not exists locale text check (locale in ('zh','en'));

create index if not exists orders_etransfer_amount_idx
  on public.orders (etransfer_amount_cents)
  where payment_method = 'etransfer';

-- ---------------------------------------------------------------- 到账记录
-- 每封读到的 Interac 到账通知存一条，不管有没有对上订单。
-- gmail_message_id 和 reference 都唯一：同一封邮件、同一笔钱只处理一次
create table if not exists public.etransfer_receipts (
  id                 uuid primary key default gen_random_uuid(),
  gmail_message_id   text not null unique,
  reference          text unique,                 -- Interac 参考号，比如 C1AehKhg7eEX
  amount_cents       int,
  sender_name        text,
  message            text,                        -- 顾客写的备注
  sent_on            text,                        -- 邮件里写的日期，原样保存
  received_at        timestamptz not null,        -- Gmail 收到邮件的时间
  verified           boolean not null default false,  -- Gmail 判定 Interac 的签名有效
  status             text not null default 'review'
                       check (status in ('matched', 'review', 'ignored', 'rejected')),
  order_id           uuid references public.orders(id) on delete set null,
  suggested_order_id uuid references public.orders(id) on delete set null,
  match_note         text,                        -- 怎么匹配上的 / 为什么要人工看
  resolved_at        timestamptz,
  created_at         timestamptz not null default now()
);

create index if not exists etransfer_receipts_status_idx on public.etransfer_receipts (status, received_at desc);

alter table public.etransfer_receipts enable row level security;
-- 只给服务端（service key）读写，前台一律看不到

-- ---------------------------------------------------------------- 设置
alter table public.site_settings
  -- 默认关：顾客看不到 e-Transfer，只有管理员能在下单页看到，用来测试
  add column if not exists etransfer_enabled  boolean not null default false,
  add column if not exists telegram_chat_id   text,
  add column if not exists gmail_last_sync_at timestamptz,
  add column if not exists gmail_last_error   text;

-- ---------------------------------------------------------------- 每分钟读一次邮箱
-- 只在有 e-Transfer 单待付款、或最近 3 天有单过期时才去叫网站（过期后才到的钱也要认领）
select cron.unschedule(jobid) from cron.job where jobname = 'etransfer-sync';

select cron.schedule(
  'etransfer-sync',
  '* * * * *',
  $job$
    select net.http_post(
      url     := 'https://www.catnapbaking.com/api/cron/etransfer',
      headers := jsonb_build_object(
        'Content-Type',  'application/json',
        'Authorization', 'Bearer ' || (
          select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'
        )
      ),
      body    := '{}'::jsonb,
      timeout_milliseconds := 25000
    )
    where exists (
      select 1 from public.orders
       where payment_method = 'etransfer'
         and (status = 'pending'
              or (status in ('expired', 'cancelled') and created_at > now() - interval '3 days'))
    );
  $job$
);
