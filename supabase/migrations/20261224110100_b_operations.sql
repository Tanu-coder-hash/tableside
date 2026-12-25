create function public.set_order_status(p_order_id uuid,p_status text)
returns void language plpgsql security definer set search_path = public,pg_temp as $$
declare o orders;
begin
  select * into o from orders where id=p_order_id for update;
  if not found or coalesce(tableside_private.role_at(o.restaurant_id),'') not in ('waiter','admin') then
    raise exception 'Floor access required';
  end if;
  if not exists(select from table_sessions where id=o.session_id and status <> 'closed') or
    p_status is null or not (
      (o.status='placed' and p_status='approved') or
      (o.status in ('placed','approved') and p_status='cancelled') or
      (o.status='ready' and p_status='served')
    ) then raise exception 'Order has changed. Refresh the floor.'; end if;
  update orders set status=p_status where id=o.id;
  update order_items set status=p_status where order_id=o.id and status <> 'cancelled';
end $$;

-- Lock parent first so that the last cook to finish always marks the ticket ready.
create function public.set_item_status(p_item_id uuid,p_status text)
returns void language plpgsql security definer set search_path = public,pg_temp as $$
declare o orders; i order_items; minutes numeric;
begin
  select * into o from orders where id=(select order_id from order_items where id=p_item_id) for update;
  if not found or coalesce(tableside_private.role_at(o.restaurant_id),'') not in ('kitchen','admin') then
    raise exception 'Kitchen access required';
  end if;
  select * into strict i from order_items where id=p_item_id and order_id=o.id for update;
  if o.status not in ('approved','preparing') or p_status is null or not (
    (i.status='approved' and p_status='preparing') or (i.status='preparing' and p_status='ready')
  ) then raise exception 'Dish has changed. Refresh the kitchen.'; end if;

  if p_status='preparing' then
    update order_items set status=p_status,started_at=clock_timestamp() where id=i.id;
  else
    update order_items set status=p_status,ready_at=clock_timestamp() where id=i.id returning * into i;
    minutes := extract(epoch from i.ready_at-i.started_at)/60;
    -- Learn once per cooked line. Ignore accidental taps and abandoned timers.
    if minutes between 0.5 and 180 then
      update menu_items set prep_minutes=round(0.8*coalesce(prep_minutes,10)+0.2*minutes,2)
        where id=i.menu_item_id and restaurant_id=o.restaurant_id;
    end if;
  end if;
  update orders set status=case when exists(
    select from order_items where order_id=o.id and status in ('approved','preparing')
  ) then 'preparing' else 'ready' end where id=o.id;
end $$;

create function public.get_estimates(p_restaurant_id uuid)
returns table(menu_item_id uuid, station_wait numeric, estimate_minutes numeric)
language sql stable security definer set search_path = public,pg_temp as $$
  with workload as (
    select m.station_id,
      sum(greatest(0,coalesce(m.prep_minutes,10)*i.quantity -
        coalesce(extract(epoch from now()-i.started_at)/60,0))) as remaining
    from order_items i join menu_items m on m.id=i.menu_item_id
    where i.restaurant_id=p_restaurant_id and i.status in ('approved','preparing')
    group by m.station_id
  )
  select m.id, round(coalesce(w.remaining,0)/coalesce(s.cooks,1),2),
    ceil(coalesce(w.remaining,0)/coalesce(s.cooks,1)+coalesce(m.prep_minutes,10))
  from menu_items m left join stations s on s.id=m.station_id
  left join workload w on w.station_id is not distinct from m.station_id
  where m.restaurant_id=p_restaurant_id and m.is_available and
    (tableside_private.role_at(p_restaurant_id) is not null or tableside_private.joined(null,p_restaurant_id))
$$;

create function public.resolve_request(p_id uuid)
returns void language plpgsql security definer set search_path = public,pg_temp as $$
begin
  update waiter_calls set status='resolved',resolved_at=now(),resolved_by=auth.uid()
    where id=p_id and status='open' and tableside_private.role_at(restaurant_id) in ('waiter','admin');
  if not found then raise exception 'Request is no longer available'; end if;
end $$;

-- amount_paise includes tip. Recheck every amount and the active session inside one transaction.
create function public.close_table(p_session_id uuid,p_cash_paise int,p_tip_paise int default 0)
returns void language plpgsql security definer set search_path = public,pg_temp as $$
declare s table_sessions; due bigint; paid bigint;
begin
  select * into s from table_sessions where id=p_session_id and status <> 'closed' for update;
  if not found or coalesce(tableside_private.role_at(s.restaurant_id),'') not in ('waiter','admin') then
    raise exception 'Active table and floor access required';
  end if;
  if exists(select from orders where session_id=s.id and status not in ('served','cancelled')) then
    raise exception 'Serve or cancel outstanding orders first';
  end if;
  select coalesce(sum(total_paise),0) into due from orders where session_id=s.id and status='served';
  select coalesce(sum(amount_paise-tip_paise),0) into paid from payments where session_id=s.id and status='paid';
  if p_cash_paise is null or p_cash_paise < 0 or p_cash_paise <> due-paid or p_tip_paise is null or p_tip_paise < 0 then
    raise exception 'Balance changed. Check the bill before taking cash.';
  end if;
  if p_cash_paise+p_tip_paise>0 then
    insert into payments(restaurant_id,session_id,amount_paise,tip_paise,method,status)
      values(s.restaurant_id,s.id,p_cash_paise+p_tip_paise,p_tip_paise,'cash','paid');
  end if;
  update waiter_calls set status='resolved',resolved_at=now(),resolved_by=auth.uid()
    where session_id=s.id and status='open';
  update table_sessions set status='closed' where id=s.id;
end $$;

revoke execute on function public.set_order_status(uuid,text), public.set_item_status(uuid,text),
  public.get_estimates(uuid), public.resolve_request(uuid), public.close_table(uuid,int,int) from public,anon;
grant execute on function public.set_order_status(uuid,text), public.set_item_status(uuid,text),
  public.get_estimates(uuid), public.resolve_request(uuid), public.close_table(uuid,int,int) to authenticated;
notify pgrst, 'reload schema';
