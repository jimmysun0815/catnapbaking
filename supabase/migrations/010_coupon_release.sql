-- 010_coupon_release
-- 订单没付成（超时、取消、Stripe 建单失败）时把券还回去。
--
-- 之前只有核销没有归还：顾客带着券走到 Stripe 结账页又退出来，
-- redeemed_count 照样 +1。限量券（max_redemptions）会被这些弃单耗光，
-- 真正想用的顾客看到的是「优惠码已达使用上限」。
--
-- 和核销一样放在数据库函数里：删核销记录和计数减一必须在同一个事务，
-- 并且对券行加锁，避免和并发的核销互相踩。

create or replace function public.coupon_release(p_order_id uuid)
returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare
  r public.coupon_redemptions;
begin
  select * into r from public.coupon_redemptions where order_id = p_order_id;
  if r.id is null then return false; end if;

  -- 先锁券行，和 coupon_redeem 的加锁顺序一致
  perform 1 from public.coupons where id = r.coupon_id for update;

  delete from public.coupon_redemptions where id = r.id;
  update public.coupons
     set redeemed_count = greatest(redeemed_count - 1, 0)
   where id = r.coupon_id;

  -- 只把没付款的单恢复成原价。已付款的单不动，金额以实收为准
  update public.orders
     set coupon_id = null, discount_cents = 0, total_cents = subtotal_cents
   where id = p_order_id and status not in ('paid','packed','picked_up','no_show','refunded');

  return true;
end;
$$;

revoke all on function public.coupon_release(uuid) from public, anon, authenticated;
