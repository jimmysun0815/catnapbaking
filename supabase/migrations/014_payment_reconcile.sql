-- 014_payment_reconcile
-- 未付款订单的定时对账：付款通知（webhook）万一没送到，网站自己去 Stripe 查真实状态。
--
-- 间隔按翻倍走：下单后 1、2、4、8、16、32 分钟各查一次。翻倍靠订单上记的
-- 「下次检查时间」实现，定时器本身只需要每分钟醒一次。
--
-- 执行前要做两件事（都在 Supabase 后台）：
--   1. Database → Extensions：打开 pg_cron 和 pg_net
--   2. SQL Editor 里存一份和 Vercel 上 CRON_SECRET 相同的密钥（不要写进这个文件）：
--        select vault.create_secret('<和 Vercel 的 CRON_SECRET 一样>', 'cron_secret');
--      以后要换密钥：
--        select vault.update_secret(
--          (select id from vault.secrets where name = 'cron_secret'), '<新密钥>');

-- ---------------------------------------------------------------- 订单上的对账进度
alter table public.orders
  add column if not exists recheck_count   int not null default 0,
  add column if not exists next_recheck_at timestamptz;

create index if not exists orders_recheck_idx
  on public.orders (next_recheck_at)
  where status = 'pending' and next_recheck_at is not null;

-- 已经卡着的未付款 Stripe 订单（最近三天的），马上查一次
update public.orders
   set next_recheck_at = now()
 where status = 'pending'
   and payment_ref like 'cs\_%'
   and created_at > now() - interval '3 days'
   and next_recheck_at is null;

-- ---------------------------------------------------------------- 每分钟醒一次
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- 同名任务先删再建，重复执行这个文件不会建出两个
select cron.unschedule(jobid) from cron.job where jobname = 'reconcile-pending-orders';

-- 只有真的有订单到点要查时才去叫网站，平时不产生任何请求
select cron.schedule(
  'reconcile-pending-orders',
  '* * * * *',
  $job$
    select net.http_post(
      url     := 'https://www.catnapbaking.com/api/cron/reconcile',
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
       where status = 'pending'
         and next_recheck_at is not null
         and next_recheck_at <= now()
    );
  $job$
);
