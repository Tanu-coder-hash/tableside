-- Hold stock for online checkout without releasing a ticket to the kitchen.
alter table public.orders drop constraint orders_status_check;
alter table public.orders add constraint orders_status_check check
 (status in ('awaiting_payment','placed','approved','preparing','ready','served','cancelled'));
create index pending_online_orders on public.orders(created_at) where status='awaiting_payment';

create or replace function public.submit_order(p_session_id uuid,p_request_id uuid,p_items jsonb,p_name text,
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
 if p_choice='razorpay' then
  if exists(select from orders x join order_private p on p.order_id=x.id
    where x.session_id=p_session_id and p.user_id=auth.uid() and x.status='awaiting_payment')
    then raise exception 'Resume your pending payment in My orders first.';end if;
  if o.total_paise<100 then raise exception 'The minimum online payment is ₹1.';end if;
  update orders set status='awaiting_payment' where id=o.id;
 end if;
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
   values(r,'confirm-'||o.id,'confirmation',o.id,p_destination,payload,case when p_choice<>'razorpay' then now() end),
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

create or replace function public.bind_checkout(p_order_id uuid,p_gateway text,p_user uuid) returns text
language plpgsql security definer set search_path=public,pg_temp as $$
declare gateway text;
begin
 perform 1 from table_sessions s join orders o on o.session_id=s.id
 where o.id=p_order_id and (o.status='served' or (o.status='awaiting_payment' and o.created_at>now()-interval '15 minutes')) and not o.paid_online and s.status<>'closed' for update of s,o;
 if not found then raise exception 'This bill cannot be paid online';end if;
 update order_private set gateway_order=coalesce(gateway_order,p_gateway)
   where order_id=p_order_id and user_id=p_user returning gateway_order into gateway;
 if gateway is null then raise exception 'Only the diner who ordered can pay this ticket';end if;
 return gateway;
end $$;

create or replace function public.capture_checkout(p_gateway text,p_payment text,p_amount int) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare ticket_row orders;
begin
 select o.* into strict ticket_row from orders o join order_private p on p.order_id=o.id where p.gateway_order=p_gateway for update of o;
 if p_amount is distinct from ticket_row.total_paise then raise exception 'Payment amount or order mismatch';end if;
 if ticket_row.paid_online then
  if not exists(select from payments where order_id=ticket_row.id and provider_ref=p_payment) then raise exception 'Payment conflict';end if;
  return;
 end if;
 if ticket_row.status not in ('served','awaiting_payment') then
   raise exception 'Checkout expired. Review this payment in Razorpay.'; end if;
 insert into payments(restaurant_id,session_id,order_id,amount_paise,method,status,provider_ref)
 values(ticket_row.restaurant_id,ticket_row.session_id,ticket_row.id,p_amount,'razorpay','paid',p_payment);
 if ticket_row.status='awaiting_payment' then
   update orders set paid_online=true,status='placed',created_at=now() where id=ticket_row.id;
   update tableside_private.notices set due_at=now(),created_at=now()
     where ticket=ticket_row.id and kind='confirmation' and state='pending';
 else
   update orders set paid_online=true where id=ticket_row.id;
 end if;
end $$;

create or replace function public.close_table(p_session_id uuid,p_cash_paise int,p_tip_paise int default 0,p_method text default 'cash') returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 perform 1 from table_sessions where id=p_session_id for update;
 if p_method not in ('cash','card','upi') then raise exception 'Unknown collection method'; end if;
 if exists(select from orders o join order_private p on p.order_id=o.id where o.session_id=p_session_id
   and o.status<>'cancelled' and p.gateway_order is not null and not o.paid_online) then raise exception 'Online checkout is pending. Finish it before closing the table.';end if;
 perform settle_internal(p_session_id,p_cash_paise,p_tip_paise);
 if p_method<>'cash' then update payments set method=p_method where session_id=p_session_id and method='cash' and status='paid';end if;
end $$;

create or replace function tableside_private.totals(r uuid,d date) returns jsonb
language sql stable set search_path=public,pg_temp as $$
 with day as (select d::timestamp at time zone 'Asia/Kolkata' as start_at,
    (d+1)::timestamp at time zone 'Asia/Kolkata' as end_at)
 select jsonb_build_object('date',d,
  'orders',(select count(*) from orders,day where restaurant_id=r and status not in ('cancelled','awaiting_payment') and created_at>=start_at and created_at<end_at),
  'sales',coalesce(sum(amount_paise-tip_paise),0),'tips',coalesce(sum(tip_paise),0))
 from payments,day where restaurant_id=r and status='paid' and created_at>=start_at and created_at<end_at
$$;


-- A paid ticket needs human refund reconciliation, never ordinary cancellation.
create function tableside_private.guard_paid() returns trigger language plpgsql as $$
begin
 if old.paid_online and new.status='cancelled' then
   raise exception 'Paid online. Contact the manager for refund reconciliation.'; end if;
 return new;
end $$;
create trigger protect_paid before update of status on public.orders
 for each row execute function tableside_private.guard_paid();

-- The worker checks the gateway first. Keep the gateway ID for late payment investigation.
create function public.expire_checkout(p_ticket uuid,p_gateway text) returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 perform 1 from orders o join order_private p on o.id=p.order_id
  where o.id=p_ticket and o.status='awaiting_payment' and not o.paid_online
  and o.created_at<now()-interval '20 minutes'
  and p.gateway_order is not distinct from p_gateway for update of o;
 if not found then return false; end if;
 update orders set status='cancelled',bill_status='screen' where id=p_ticket;
 update order_items set status='cancelled' where order_id=p_ticket;
 update order_private set destination=null where order_id=p_ticket;
 return true;
end $$;
revoke execute on function public.expire_checkout(uuid,text) from public,anon,authenticated;
grant execute on function public.expire_checkout(uuid,text) to service_role;
notify pgrst,'reload schema';
