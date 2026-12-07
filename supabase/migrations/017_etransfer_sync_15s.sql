-- e-Transfer 读收款邮箱：从每分钟改成每 15 秒
-- 依赖迁移 016。pg_cron 1.5 起支持「N seconds」写法（Supabase 自带）。重复执行是安全的。
-- 仍然只在有 e-Transfer 单待付款、或最近 3 天有单过期时才去叫网站，平时不产生请求。

select cron.unschedule(jobid) from cron.job where jobname = 'etransfer-sync';

select cron.schedule(
  'etransfer-sync',
  '15 seconds',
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

-- 检查：schedule 应显示 15 seconds
select jobname, schedule, active from cron.job where jobname = 'etransfer-sync';
