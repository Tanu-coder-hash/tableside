-- Keep the existing guest waiter_calls contract as the single queue.
create table public.staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants on delete cascade,
  display_name text not null check (length(trim(display_name)) between 1 and 80),
  role text not null check (role in ('waiter','kitchen','admin'))
);
create table public.stations (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  cooks int not null default 1 check (cooks between 1 and 100),
  unique(restaurant_id, name),
  unique(restaurant_id, id)
);

-- Preserve pre-existing station assignments without guessing station names.
insert into public.stations(id, restaurant_id, name)
select distinct station_id, restaurant_id, 'Station ' || station_id::text
from public.menu_items where station_id is not null;
alter table public.menu_items add constraint menu_station_fk
  foreign key (restaurant_id, station_id) references public.stations(restaurant_id, id);
alter table public.waiter_calls add column restaurant_id uuid references public.restaurants on delete cascade;
update public.waiter_calls c set restaurant_id = s.restaurant_id from public.table_sessions s where s.id = c.session_id;
alter table public.waiter_calls alter column restaurant_id set not null;
alter table public.waiter_calls add column resolved_at timestamptz;
alter table public.waiter_calls add column resolved_by uuid;
create index calls_by_session on public.waiter_calls(restaurant_id,session_id,status);
create index payments_by_session on public.payments(restaurant_id,session_id);
create unique index one_active_session on public.table_sessions(table_id) where status <> 'closed';

create schema if not exists tableside_private;
revoke all on schema tableside_private from public;
grant usage on schema tableside_private to authenticated;

create function tableside_private.role_at(r uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.staff where user_id = auth.uid() and restaurant_id = r
$$;
create function tableside_private.joined(s uuid, r uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.session_guests g
    join public.table_sessions t on t.id = g.session_id and t.restaurant_id = g.restaurant_id
    where g.user_id = auth.uid() and g.restaurant_id = r and (s is null or g.session_id = s)
      and t.status <> 'closed')
$$;

do $$
declare t text;
begin
  foreach t in array array['staff','restaurants','tables','stations','table_sessions','session_guests',
    'menu_items','orders','order_items','waiter_calls','payments','reviews'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, public', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    if t in ('tables','stations','table_sessions','orders','order_items','menu_items','waiter_calls','payments')
      and exists(select from pg_publication where pubname = 'supabase_realtime')
      and not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t)
    then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

create policy own_profile on public.staff for select to authenticated using (user_id = auth.uid());
create policy staff_location on public.restaurants for select to authenticated using (tableside_private.role_at(id) is not null);
create policy staff_tables on public.tables for select to authenticated using (tableside_private.role_at(restaurant_id) is not null);
create policy staff_stations on public.stations for select to authenticated using (tableside_private.role_at(restaurant_id) is not null);
create policy own_session on public.table_sessions for select to authenticated using (
  tableside_private.role_at(restaurant_id) is not null or tableside_private.joined(id, restaurant_id));
create policy own_membership on public.session_guests for select to authenticated using (user_id = auth.uid());
create policy location_menu on public.menu_items for select to authenticated using (
  tableside_private.role_at(restaurant_id) is not null or tableside_private.joined(null, restaurant_id));
create policy session_orders on public.orders for select to authenticated using (
  tableside_private.role_at(restaurant_id) is not null or tableside_private.joined(session_id, restaurant_id));
create policy session_lines on public.order_items for select to authenticated using (
  tableside_private.role_at(restaurant_id) is not null or exists (
    select from public.orders o where o.id = order_id and o.restaurant_id = order_items.restaurant_id));
create policy floor_calls on public.waiter_calls for select to authenticated using (
  tableside_private.role_at(restaurant_id) in ('admin','waiter'));
create policy floor_payments on public.payments for select to authenticated using (
  tableside_private.role_at(restaurant_id) in ('admin','waiter'));
create policy admin_reviews on public.reviews for select to authenticated using (tableside_private.role_at(restaurant_id) = 'admin');
grant insert on public.reviews to authenticated;
create policy write_review on public.reviews for insert to authenticated with check (
  tableside_private.joined(session_id, restaurant_id));

grant insert, update on public.menu_items, public.stations to authenticated;
create policy manage_menu on public.menu_items for all to authenticated using (tableside_private.role_at(restaurant_id) = 'admin')
  with check (tableside_private.role_at(restaurant_id) = 'admin' and length(trim(name)) > 0 and prep_minutes between 0.01 and 999);
create policy manage_stations on public.stations for all to authenticated using (tableside_private.role_at(restaurant_id) = 'admin')
  with check (tableside_private.role_at(restaurant_id) = 'admin');

-- Serialize simultaneous scans on the physical table, including when no session exists yet.
create or replace function public.join_table(p_qr_token text, p_display_name text default 'Guest')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare t tables; s table_sessions;
begin
  if auth.uid() is null then raise exception 'Sign in to join'; end if;
  select * into strict t from tables where qr_token = p_qr_token for update;
  select * into s from table_sessions where table_id = t.id and status <> 'closed' for update;
  if not found then
    insert into table_sessions(restaurant_id,table_id) values(t.restaurant_id,t.id) returning * into s;
  end if;
  insert into session_guests(restaurant_id,session_id,user_id,display_name)
    values(t.restaurant_id,s.id,auth.uid(),left(p_display_name,80)) on conflict(session_id,user_id) do nothing;
  return jsonb_build_object('session_id',s.id,'restaurant_id',t.restaurant_id,'table_id',t.id);
exception when no_data_found then raise exception 'Invalid QR token';
end $$;

create or replace function public.place_order(p_session_id uuid, p_items jsonb, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare s table_sessions; o orders; m menu_items; item jsonb; qty int; total int := 0;
begin
  select * into s from table_sessions where id = p_session_id and status = 'open' for update;
  if not found or not tableside_private.joined(s.id,s.restaurant_id) then raise exception 'Join an open session first'; end if;
  select * into o from orders where request_id = p_request_id and session_id = s.id;
  if found then
    return jsonb_build_object('order_id',o.id,'total_paise',o.total_paise,'duplicate',true);
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 100 then
    raise exception 'Choose 1 to 100 dishes';
  end if;
  insert into orders(restaurant_id,session_id,request_id) values(s.restaurant_id,s.id,p_request_id) returning * into o;
  for item in select * from jsonb_array_elements(p_items) loop
    qty := (item->>'quantity')::int;
    if qty is null or qty not between 1 and 100 then raise exception 'Invalid quantity'; end if;
    select * into m from menu_items where id = (item->>'menu_item_id')::uuid and restaurant_id = s.restaurant_id and is_available for share;
    if not found then raise exception 'Item unavailable'; end if;
    insert into order_items(restaurant_id,order_id,menu_item_id,quantity,unit_price_paise)
      values(s.restaurant_id,o.id,m.id,qty,m.price_paise);
    total := total + m.price_paise * qty;
  end loop;
  update orders set total_paise = total where id = o.id;
  return jsonb_build_object('order_id',o.id,'total_paise',total,'duplicate',false);
end $$;

create or replace function public.call_waiter(p_session_id uuid, p_reason text default 'Assistance requested')
returns public.waiter_calls language plpgsql security definer set search_path = public, pg_temp as $$
declare s table_sessions; c waiter_calls;
begin
  select * into s from table_sessions where id = p_session_id and status <> 'closed' for update;
  if not found or not tableside_private.joined(s.id,s.restaurant_id) then raise exception 'Join the table first'; end if;
  insert into waiter_calls(restaurant_id,session_id,reason)
    values(s.restaurant_id,s.id,coalesce(nullif(left(trim(p_reason),200),''),'Assistance requested')) returning * into c;
  return c;
end $$;
revoke execute on function public.join_table(text,text), public.place_order(uuid,jsonb,uuid), public.call_waiter(uuid,text) from public, anon;
grant execute on function public.join_table(text,text), public.place_order(uuid,jsonb,uuid), public.call_waiter(uuid,text) to authenticated;
