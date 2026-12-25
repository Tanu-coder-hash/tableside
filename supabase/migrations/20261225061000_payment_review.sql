-- A delayed bank capture must not resurrect an expired order or inflate food sales.
create table tableside_private.late_payments(
 payment_id text primary key, ticket uuid not null references public.orders(id),
 amount_paise int not null check(amount_paise>0), received_at timestamptz not null default now(),
 resolved_at timestamptz
);
revoke all on tableside_private.late_payments from public,anon,authenticated;

create function public.record_capture(p_gateway text,p_payment text,p_amount int,p_merchant uuid)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare t orders;
begin
 select o.* into strict t from orders o join order_private p on p.order_id=o.id
  where p.gateway_order=p_gateway and o.restaurant_id=p_merchant for update of o;
 if t.total_paise is distinct from p_amount then raise exception 'Amount mismatch';end if;
 if t.status='cancelled' then
  insert into tableside_private.late_payments(payment_id,ticket,amount_paise)
   values(p_payment,t.id,p_amount) on conflict(payment_id) do nothing;
  return false;
 end if;
 perform capture_checkout(p_gateway,p_payment,p_amount);
 return true;
end $$;
revoke execute on function public.record_capture(text,text,int,uuid) from public,anon,authenticated;
grant execute on function public.record_capture(text,text,int,uuid) to service_role;

create or replace function public.owner_snapshot() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare r uuid; today date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 select restaurant_id into r from staff where user_id=auth.uid() and role='admin';
 if r is null then raise exception 'Manager access required';end if;
 return tableside_private.totals(r,today)||jsonb_build_object(
  'late_payments',coalesce((select jsonb_agg(jsonb_build_object(
    'ticket',o.ticket_no,'amount',p.amount_paise,'payment',p.payment_id))
    from tableside_private.late_payments p join orders o on p.ticket=o.id
    where o.restaurant_id=r and p.resolved_at is null),'[]'::jsonb),
  'settings',(select to_jsonb(s)-'restaurant_id' from tableside_private.settings s where s.restaurant_id=r),
  'feedback',coalesce((select jsonb_agg(x) from (
   select t.label,rv.rating,rv.comment,rv.created_at from reviews rv join table_sessions ts on ts.id=rv.session_id
   join tables t on t.id=ts.table_id where rv.restaurant_id=r order by rv.created_at desc limit 10) x),'[]'::jsonb),
  'failed',(select count(*) from tableside_private.notices where restaurant_id=r and state='failed' and created_at>now()-interval '24 hours')
     +(select count(*) from orders where restaurant_id=r and bill_status='failed' and created_at>now()-interval '24 hours'));
end $$;

notify pgrst,'reload schema';

-- The app only offers pay-now after the migrations are installed.
create function public.checkout_ready() returns boolean language sql stable as $$ select true $$;
revoke execute on function public.checkout_ready() from public,anon,authenticated;
grant execute on function public.checkout_ready() to service_role;
notify pgrst,'reload schema';
