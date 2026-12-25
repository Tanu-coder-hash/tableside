-- One tenant per venue. Secrets and delivery addresses stay outside the public API.
alter table public.menu_items add column stock integer check (stock >= 0);
create index paid_by_day on public.payments(restaurant_id,created_at) where status='paid';
create index orders_by_day on public.orders(restaurant_id,created_at);
create index reviews_by_day on public.reviews(restaurant_id,created_at desc);
create index orders_for_session on public.orders(session_id);
create index open_tables on public.table_sessions(restaurant_id) where status<>'closed';
create unique index captured_reference on public.payments(provider_ref)
 where method='razorpay' and status='paid' and provider_ref is not null;

-- Provision a customer in one transaction using a confirmed, dedicated Auth account.
create function public.provision_restaurant(p_name text,p_manager uuid,p_tables int)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare r uuid;
begin
 if length(trim(p_name)) not between 1 and 42 or p_tables is null or p_tables not between 1 and 300
    or not exists(select from auth.users a where a.id=p_manager and to_jsonb(a)->>'email_confirmed_at' is not null)
 then raise exception 'Check restaurant name, confirmed manager and table count'; end if;
 insert into restaurants(name) values(trim(p_name)) returning id into r;
 insert into staff(user_id,restaurant_id,display_name,role) values(p_manager,r,'Manager','admin');
 insert into tables(restaurant_id,label)
 select r,'Table '||lpad(n::text,greatest(2,length(n::text)), '0') from generate_series(1,p_tables) n;
 return r;
end $$;
revoke execute on function public.provision_restaurant(text,uuid,int) from public,anon,authenticated;
grant execute on function public.provision_restaurant(text,uuid,int) to service_role;

create table tableside_private.settings(
 restaurant_id uuid primary key references public.restaurants on delete cascade,
 owner_contact text, staff_contact text, review_url text
);
create table tableside_private.reservations(
 ticket uuid not null references public.orders on delete cascade,
 dish uuid not null references public.menu_items, portions int not null check(portions>0),
 primary key(ticket,dish)
);
create table tableside_private.notices(
 id uuid primary key default gen_random_uuid(),
 restaurant_id uuid not null references public.restaurants on delete cascade,
 event_key text not null unique,
 kind text not null check(kind in ('confirmation','receipt','feedback','assistance','concern','report')),
 ticket uuid references public.orders on delete cascade,
 destination text, details jsonb not null,
 due_at timestamptz, created_at timestamptz not null default now(), attempts int not null default 0,
 state text not null default 'pending' check(state in ('pending','sending','submitted','failed','skipped')),
 provider_id text
);
create index notices_pending on tableside_private.notices(due_at,restaurant_id)
 where state in ('pending','sending');
create table tableside_private.feedback_keys(
 code uuid primary key default gen_random_uuid(), session_id uuid not null references public.table_sessions on delete cascade,
 diner uuid not null, expires_at timestamptz, unique(session_id,diner)
);
revoke all on all tables in schema tableside_private from anon,authenticated,public;

create function public.configure_delivery(p_owner text,p_staff text,p_url text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare r uuid; contact text;
begin
 select restaurant_id into r from staff where user_id=auth.uid() and role='admin';
 if r is null then raise exception 'Manager access required';end if;
 foreach contact in array array[trim(p_owner),trim(p_staff)] loop
  if contact<>'' and (length(contact)>254 or contact !~ '^([+][1-9][0-9]{7,14}|[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+)$')
   then raise exception 'Enter an email address or a WhatsApp number with country code';end if;
 end loop;
 if trim(p_url)<>'' and (length(p_url)>1000 or trim(p_url) !~ '^https://(g[.]page|maps[.]app[.]goo[.]gl|search[.]google[.]com|www[.]google[.]com|maps[.]google[.]com)/[^[:space:]]+$') then
  raise exception 'Use the HTTPS review link from Google Business Profile';end if;
 insert into tableside_private.settings values(r,nullif(trim(p_owner),''),nullif(trim(p_staff),''),nullif(trim(p_url),''))
 on conflict(restaurant_id) do update set owner_contact=excluded.owner_contact,staff_contact=excluded.staff_contact,review_url=excluded.review_url;
end $$;

-- Sales are captured money, net of tips. Open and cancelled orders never inflate receipts.
create function tableside_private.totals(r uuid,d date) returns jsonb
language sql stable set search_path=public,pg_temp as $$
 with day as (select d::timestamp at time zone 'Asia/Kolkata' as start_at,
    (d+1)::timestamp at time zone 'Asia/Kolkata' as end_at)
 select jsonb_build_object('date',d,
  'orders',(select count(*) from orders,day where restaurant_id=r and status<>'cancelled' and created_at>=start_at and created_at<end_at),
  'sales',coalesce(sum(amount_paise-tip_paise),0),'tips',coalesce(sum(tip_paise),0))
 from payments,day where restaurant_id=r and status='paid' and created_at>=start_at and created_at<end_at
$$;

create function public.owner_snapshot() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare r uuid; today date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 select restaurant_id into r from staff where user_id=auth.uid() and role='admin';
 if r is null then raise exception 'Manager access required';end if;
 return tableside_private.totals(r,today)||jsonb_build_object(
  'settings',(select to_jsonb(s)-'restaurant_id' from tableside_private.settings s where s.restaurant_id=r),
  'feedback',coalesce((select jsonb_agg(x) from (
   select t.label,rv.rating,rv.comment,rv.created_at from reviews rv join table_sessions ts on ts.id=rv.session_id
   join tables t on t.id=ts.table_id where rv.restaurant_id=r order by rv.created_at desc limit 10) x),'[]'::jsonb),
  'failed',(select count(*) from tableside_private.notices where restaurant_id=r and state='failed' and created_at>now()-interval '24 hours')
     +(select count(*) from orders where restaurant_id=r and bill_status='failed' and created_at>now()-interval '24 hours'));
end $$;

-- Lock the session, then all requested dishes in UUID order. On any error, order, lines,
-- reserved portions and scheduled messages roll back together. NULL means unlimited portions.
alter function public.submit_order(uuid,uuid,jsonb,text,text,text,text,text,int) set schema tableside_private;
revoke execute on function tableside_private.submit_order(uuid,uuid,jsonb,text,text,text,text,text,int) from public,anon,authenticated;
create function public.submit_order(p_session_id uuid,p_request_id uuid,p_items jsonb,p_name text,
 p_note text,p_choice text,p_delivery text,p_destination text,p_expected int,
 p_updates boolean default false,p_followup boolean default false)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r uuid; result jsonb; o orders; line record; payload jsonb; invite uuid;
begin
 select restaurant_id into r from table_sessions where id=p_session_id and status='open' for update;
 if r is null or not tableside_private.joined(p_session_id,r) then raise exception 'Join an open session first';end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 100 then raise exception 'Check your cart';end if;
 perform id from menu_items where restaurant_id=r and id in
   (select (j->>'menu_item_id')::uuid from jsonb_array_elements(p_items) j) order by id for update;
 result:=tableside_private.submit_order(p_session_id,p_request_id,p_items,p_name,p_note,p_choice,p_delivery,p_destination,p_expected);
 if (result->>'duplicate')::boolean then return result;end if;
 select * into strict o from orders where id=(result->>'order_id')::uuid;
 for line in select m.id,m.stock,m.name,sum(i.quantity)::int as quantity from order_items i
   join menu_items m on i.menu_item_id=m.id where i.order_id=o.id and m.stock is not null group by m.id loop
  if line.quantity>line.stock then raise exception 'Only % portions of % left. Update your cart.',line.stock,line.name;end if;
  update menu_items set stock=stock-line.quantity where id=line.id;
  insert into tableside_private.reservations values(o.id,line.id,line.quantity);
 end loop;
 if p_delivery<>'screen' and p_updates then
  select jsonb_build_object('hotel',h.name,'label',t.label,'number',o.ticket_no,'eta',o.eta_minutes,'total',o.total_paise)
   into payload from restaurants h join tables t on t.restaurant_id=h.id join table_sessions s on s.table_id=t.id where s.id=o.session_id;
  insert into tableside_private.notices(restaurant_id,event_key,kind,ticket,destination,details,due_at)
   values(r,'confirm-'||o.id,'confirmation',o.id,p_destination,payload,now()),
         (r,'receipt-'||o.id,'receipt',o.id,p_destination,payload,null);
  if p_followup then
   insert into tableside_private.feedback_keys(session_id,diner) values(o.session_id,auth.uid())
    on conflict(session_id,diner) do update set diner=excluded.diner returning code into invite;
   insert into tableside_private.notices(restaurant_id,event_key,kind,ticket,destination,details)
    values(r,'feedback-'||o.id,'feedback',o.id,p_destination,payload||jsonb_build_object('code',invite));
  end if;
 end if;
 return result;
end $$;

create function tableside_private.after_ticket() returns trigger language plpgsql
security definer set search_path=public,pg_temp as $$
begin
 if new.status='cancelled' and old.status<>'cancelled' then
  perform id from menu_items where id in (select dish from tableside_private.reservations where ticket=new.id) order by id for update;
  update menu_items m set stock=m.stock+b.portions from tableside_private.reservations b where b.ticket=new.id and m.id=b.dish;
  delete from tableside_private.reservations where ticket=new.id;
  update tableside_private.notices set state='skipped',destination=null where ticket=new.id and state='pending';
 elsif new.status='served' and old.status<>'served' then
  delete from tableside_private.reservations where ticket=new.id;
  update tableside_private.notices set state='skipped',destination=null where ticket=new.id and kind='confirmation' and state='pending';
 end if;
 return new;
end $$;
create trigger release_stock after update of status on public.orders for each row execute function tableside_private.after_ticket();

-- A payment receipt is separate from the itemised bill issued on service.
create function tableside_private.schedule_paid(ticket_id uuid) returns void language plpgsql
set search_path=public,pg_temp as $$
declare invitation uuid;
begin
 update tableside_private.notices set due_at=now() where ticket=ticket_id and kind='receipt' and state='pending' and due_at is null;
 select (details->>'code')::uuid into invitation from tableside_private.notices where ticket=ticket_id and kind='feedback' and state='pending';
 if invitation is not null then
  update tableside_private.feedback_keys set expires_at=now()+interval '7 days' where code=invitation and expires_at is null;
  if found then
   update tableside_private.notices set due_at=now()+interval '20 minutes' where ticket=ticket_id and kind='feedback';
  else
   update tableside_private.notices set destination=null,state='skipped' where ticket=ticket_id and kind='feedback';
  end if;
 end if;
end $$;
create function tableside_private.after_payment() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_table_name='orders' then perform tableside_private.schedule_paid(new.id);
 else
  perform tableside_private.schedule_paid(id) from orders where session_id=new.id and status='served' and not paid_online;
 end if;
 return new;
end $$;
create trigger online_receipt after update of paid_online on public.orders for each row
 when(new.paid_online and not old.paid_online) execute function tableside_private.after_payment();
create trigger counter_receipts after update of status on public.table_sessions for each row
 when(new.status='closed' and old.status<>'closed') execute function tableside_private.after_payment();

create function tableside_private.help_alert() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 insert into tableside_private.notices(restaurant_id,event_key,kind,destination,details,due_at)
 select new.restaurant_id,'help-'||new.id,'assistance',s.staff_contact,
  jsonb_build_object('hotel',h.name,'label',t.label,'reason',new.reason,'call',new.id),now()
 from tableside_private.settings s join restaurants h on h.id=s.restaurant_id
 join table_sessions ts on ts.id=new.session_id join tables t on t.id=ts.table_id
 where s.restaurant_id=new.restaurant_id and s.staff_contact is not null;
 return new;
end $$;
create trigger notify_floor after insert on public.waiter_calls for each row execute function tableside_private.help_alert();

create or replace function public.call_waiter(p_session_id uuid,p_reason text default 'Assistance requested')
returns public.waiter_calls language plpgsql security definer set search_path=public,pg_temp as $$
declare s table_sessions; c waiter_calls; reason_text text:=coalesce(nullif(trim(left(p_reason,200)),''),'Assistance requested');
begin
 select * into s from table_sessions where id=p_session_id and status<>'closed' for update;
 if not found or not tableside_private.joined(s.id,s.restaurant_id) then raise exception 'Join the table first';end if;
 select * into c from waiter_calls where session_id=s.id and status='open' and reason=reason_text limit 1;
 if found then return c;end if;
 if (select count(*) from waiter_calls where session_id=s.id and created_at>now()-interval '1 minute')>=5
  then raise exception 'A waiter has already been notified';end if;
 insert into waiter_calls(session_id,restaurant_id,reason) values(s.id,s.restaurant_id,reason_text) returning * into c;
 return c;
end $$;

-- Both immediate and post-visit feedback are scoped to a single ordering browser.
alter table public.reviews add column reviewer uuid;
create unique index one_rating_per_guest on public.reviews(session_id,reviewer) where reviewer is not null;
revoke insert on public.reviews from authenticated;
drop policy write_review on public.reviews;
create function public.submit_feedback(p_session uuid default null,p_code uuid default null,p_rating int default null,p_comment text default '')
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare s uuid; member uuid; r uuid; k uuid; chosen tableside_private.settings;
begin
 if p_rating is null or p_rating not between 1 and 5 or length(p_comment)>1000 then raise exception 'Check your review';end if;
 if p_code is not null then
  select session_id,diner into s,member from tableside_private.feedback_keys
   where code=p_code and expires_at>now() for update;
 else
  s:=p_session; member:=auth.uid();
  if not exists(select from table_sessions where id=s and status<>'closed') then raise exception 'This visit has ended';end if;
 end if;
 select o.restaurant_id into r from orders o join order_private p on p.order_id=o.id
   where o.session_id=s and p.user_id=member and o.status='served' limit 1;
 if r is null then raise exception 'Use a valid feedback link or wait until your meal is served';end if;
 insert into reviews(restaurant_id,session_id,reviewer,rating,comment) values(r,s,member,p_rating,trim(p_comment))
 on conflict do nothing returning id into k;
 if k is null then raise exception 'Feedback already received for this visit';end if;
 update tableside_private.feedback_keys set expires_at=now() where session_id=s and diner=member;
 update tableside_private.notices n set state='skipped',destination=null
  from order_private p join orders o on p.order_id=o.id
  where n.ticket=o.id and o.session_id=s and p.user_id=member and n.kind='feedback' and n.state='pending';
 select * into chosen from tableside_private.settings where restaurant_id=r;
 if p_rating<=3 and chosen.owner_contact is not null then
  insert into tableside_private.notices(restaurant_id,event_key,kind,destination,details,due_at)
   select r,'concern-'||k,'concern',chosen.owner_contact,
    jsonb_build_object('hotel',h.name,'label',t.label,'rating',p_rating,'comment',left(trim(p_comment),400)),now()
    from restaurants h join tables t on t.restaurant_id=h.id join table_sessions ts on ts.table_id=t.id where ts.id=s;
 end if;
 return jsonb_build_object('review_url',chosen.review_url);
end $$;

-- 23:00 India time snapshot. Multiple schedulers cannot enqueue the same venue and day twice.
create function tableside_private.daily_reports(at_time timestamptz) returns void
language plpgsql set search_path=public,pg_temp as $$
declare local_time timestamp:=at_time at time zone 'Asia/Kolkata';
begin
 if local_time::time>=time '23:00' then
  insert into tableside_private.notices(restaurant_id,event_key,kind,destination,details,due_at)
   select h.id,'report-'||h.id||'-'||local_time::date,'report',s.owner_contact,
    tableside_private.totals(h.id,local_time::date)||jsonb_build_object('hotel',h.name),now()
   from restaurants h join tableside_private.settings s on s.restaurant_id=h.id
    where s.owner_contact is not null and not exists(select from tableside_private.notices
      where event_key='report-'||h.id||'-'||local_time::date)
    on conflict (event_key) do nothing;
 end if;
end $$;

-- The worker receives short, exclusive leases. Retries use the same event key.
create function public.claim_notices(p_restaurant uuid default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare batch jsonb;
begin
 if p_restaurant is null then perform tableside_private.daily_reports(now());end if;
 update tableside_private.notices n set state='skipped',destination=null
  where (p_restaurant is null or restaurant_id=p_restaurant) and state='pending' and (
   (kind='assistance' and not exists(select from waiter_calls c where c.id=(n.details->>'call')::uuid and c.status='open'))
   or (kind='confirmation' and created_at < now()-interval '30 minutes'));
 update tableside_private.notices set state='failed',destination=null
  where (p_restaurant is null or restaurant_id=p_restaurant) and state in ('pending','sending')
  and (created_at<now()-interval '48 hours' or (attempts>=5 and due_at<=now()));
 if p_restaurant is null then
  delete from tableside_private.notices where created_at<now()-interval '30 days' and destination is null;
  delete from tableside_private.feedback_keys f where expires_at<now()-interval '1 day'
    or (expires_at is null and exists(select from table_sessions t where t.id=f.session_id and t.status='closed'));
  update order_private p set destination=null from orders o where p.order_id=o.id and p.destination is not null
    and o.created_at<now()-interval '48 hours';
  update orders set bill_status='failed' where created_at<now()-interval '48 hours' and bill_status in ('queued','sending','retry','waiting');
 end if;
 with candidates as (
  select id from tableside_private.notices
  where (p_restaurant is null or restaurant_id=p_restaurant) and state in ('pending','sending')
    and due_at<=now() and destination is not null and attempts<5
  order by due_at,id limit 20 for update skip locked
 ), leased as (
  update tableside_private.notices n set attempts=attempts+1,state='sending',due_at=now()+interval '2 minutes'
   from candidates c where c.id=n.id returning n.id,n.kind,n.attempts,n.destination,n.details
 ) select coalesce(jsonb_agg(leased),'[]'::jsonb) into batch from leased;
 return batch;
end $$;
create function public.notice_result(p_id uuid,p_attempt int,p_provider text) returns void
language sql security definer set search_path=public,pg_temp as $$
 update tableside_private.notices set
   provider_id=nullif(p_provider,''),
   state=case when nullif(p_provider,'') is not null then 'submitted' when attempts>=5 then 'failed' else 'pending' end,
   destination=case when nullif(p_provider,'') is not null or attempts>=5 then null else destination end,
   due_at=now()+make_interval(mins=>2*attempts)
 where id=p_id and state='sending' and attempts=p_attempt
$$;
create function public.pending_bills(p_restaurant uuid default null) returns table(id uuid)
language sql stable security definer set search_path=public,pg_temp as $$
 select o.id from orders o join order_private p on p.order_id=o.id
 where (p_restaurant is null or o.restaurant_id=p_restaurant) and o.status='served'
 and o.bill_status in ('queued','sending','retry') and p.destination is not null and p.attempts<5
 and (p.locked_until is null or p.locked_until<now()) order by p.attempts,o.created_at limit 20
$$;

revoke execute on all functions in schema tableside_private from public,anon,authenticated;
grant execute on function tableside_private.role_at(uuid),tableside_private.joined(uuid,uuid),tableside_private.owns_ticket(uuid) to authenticated;
revoke execute on function public.claim_notices(uuid),public.notice_result(uuid,int,text),public.pending_bills(uuid),
 public.owner_snapshot(),public.configure_delivery(text,text,text),public.submit_order(uuid,uuid,jsonb,text,text,text,text,text,int,boolean,boolean),
 public.submit_feedback(uuid,uuid,int,text) from public,anon,authenticated;
grant execute on function public.claim_notices(uuid),public.notice_result(uuid,int,text),public.pending_bills(uuid) to service_role;
grant execute on function public.owner_snapshot(),public.configure_delivery(text,text,text),
 public.submit_order(uuid,uuid,jsonb,text,text,text,text,text,int,boolean,boolean) to authenticated;
grant execute on function public.submit_feedback(uuid,uuid,int,text) to anon,authenticated;
notify pgrst,'reload schema';

-- Serialise rotation with scans. Never invalidate a party's menu during service.
create function public.replace_qr(p_table uuid,p_current text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 perform 1 from tables t where t.id=p_table and t.qr_token=p_current
   and tableside_private.role_at(t.restaurant_id)='admin' for update;
 if not found then raise exception 'Manager access and the current code are required';end if;
 if exists(select from table_sessions where table_id=p_table and status<>'closed') then
   raise exception 'Close the current visit before replacing the code';
 end if;
 update tables set qr_token=default where id=p_table;
end $$;
revoke execute on function public.replace_qr(uuid,text) from public,anon;
grant execute on function public.replace_qr(uuid,text) to authenticated;
notify pgrst,'reload schema';
