-- Catalog metadata is managed by each restaurant. Photos 1..16 index the bundled food collection.
alter table public.menu_items
  add column cuisine text not null default 'Indian',
  add column category text not null default 'Mains',
  add column vegetarian boolean,
  add column photo int check (photo between 1 and 16),
  add column popular boolean not null default false;

alter table public.orders
  add column diner text not null default 'Guest',
  add column instructions text not null default '',
  add column pay_choice text not null default 'cash' check (pay_choice in ('cash','card','upi','razorpay')),
  add column eta_minutes integer,
  add column delivery text not null default 'screen' check (delivery in ('screen','email','whatsapp')),
  add column bill_status text not null default 'screen',
  add column paid_online boolean not null default false;
alter table public.order_items add column dish_name text;
update public.order_items i set dish_name=m.name from public.menu_items m where m.id=i.menu_item_id;
alter table public.payments drop constraint payments_method_check;
alter table public.payments add constraint payments_method_check check (method in ('cash','card','upi','razorpay'));
alter table public.payments add column order_id uuid references public.orders on delete cascade;
create unique index charge_once on public.payments(order_id) where method='razorpay' and status='paid';

-- Contact details and provider identifiers never appear in guest or staff queries or Realtime.
create table public.order_private(
 order_id uuid primary key references public.orders on delete cascade,
 user_id uuid not null, destination text, attempts int not null default 0,
 locked_until timestamptz, provider_id text, gateway_order text unique
);
alter table public.order_private enable row level security;
revoke all on public.order_private from anon,authenticated,public;
grant all on public.order_private to service_role;

alter function public.join_table(text,text) rename to open_session_internal;
revoke execute on function public.open_session_internal(text,text) from authenticated, anon, public;
create function public.join_table(p_qr_token text,p_display_name text default 'Guest')
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 result:=open_session_internal(p_qr_token,p_display_name);
 return result || (select jsonb_build_object('name',r.name,'label',t.label)
    from tables t join restaurants r on r.id=t.restaurant_id where t.id=(result->>'table_id')::uuid);
end $$;

create function public.submit_order(p_session_id uuid,p_request_id uuid,p_items jsonb,p_name text,
 p_note text,p_choice text,p_delivery text,p_destination text,p_expected int)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb; ticket uuid; eta int;
begin
 if length(trim(p_name)) not between 1 and 50 or length(p_note)>300 then raise exception 'Check your name and instructions'; end if;
 if p_delivery='email' and (length(coalesce(p_destination,''))>254 or coalesce(p_destination,'') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$') then raise exception 'Check your email address';end if;
 if p_delivery='whatsapp' and coalesce(p_destination,'') !~ '^[+][1-9][0-9]{7,14}$' then raise exception 'Use the country code and phone number';end if;
 result:=place_order(p_session_id,p_items,p_request_id);
 ticket:=(result->>'order_id')::uuid;
 if (result->>'duplicate')::boolean then
   if not exists(select from order_private where order_id=ticket and user_id=auth.uid()) then raise exception 'Duplicate request'; end if;
   return result;
 end if;
 if (result->>'total_paise')::int is distinct from p_expected then raise exception 'Prices changed. Check the updated total before placing your order.'; end if;
 update order_items i set dish_name=m.name from menu_items m where i.order_id=ticket and m.id=i.menu_item_id;
 select ceil(max(e.station_wait+coalesce(m.prep_minutes,10)*i.quantity)) into eta
 from order_items i join menu_items m on i.menu_item_id=m.id
 join get_estimates((select restaurant_id from orders where id=ticket)) e on e.menu_item_id=m.id
 where i.order_id=ticket;
 update orders set diner=trim(p_name),instructions=trim(p_note),pay_choice=p_choice,eta_minutes=eta,
    delivery=p_delivery,bill_status=case when p_delivery='screen' then 'screen' else 'waiting' end where id=ticket;
 insert into order_private(order_id,user_id,destination)
 values(ticket,auth.uid(),case when p_delivery<>'screen' then p_destination end);
 return result;
end $$;

create or replace function public.set_order_status(p_order_id uuid,p_status text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare o orders; actor text;
begin
 select * into strict o from orders where id=p_order_id for update;
 actor:=coalesce(tableside_private.role_at(o.restaurant_id),'');
 if p_status='approved' and actor not in ('admin','kitchen') then raise exception 'Kitchen access required';end if;
 if p_status='served' and actor not in ('admin','waiter') then raise exception 'Floor access required';end if;
 if p_status='cancelled' and actor not in ('admin','waiter','kitchen') then raise exception 'Staff access required';end if;
 if not exists(select from table_sessions where id=o.session_id and status<>'closed') or p_status is null or
 not ((o.status='placed' and p_status='approved') or (o.status in ('placed','approved') and p_status='cancelled')
   or (o.status='ready' and p_status='served')) then raise exception 'This ticket has already changed. Refresh and try again.'; end if;
 update orders set status=p_status,bill_status=case when p_status='served' and delivery<>'screen' then 'queued' else bill_status end where id=o.id;
 update order_items set status=p_status where order_id=o.id and status<>'cancelled';
 if p_status='cancelled' then update order_private set destination=null where order_id=o.id;end if;
end $$;

-- A served order is eligible once. A lease allows a worker to recover an interrupted attempt.
create function public.claim_bill(p_order_id uuid) returns text
language plpgsql security definer set search_path=public,pg_temp as $$
declare contact text;
begin
 update order_private p set attempts=attempts+1,locked_until=now()+interval '2 minutes'
 from orders o where p.order_id=p_order_id and o.id=p.order_id and o.status='served'
 and o.bill_status in ('queued','retry','sending') and p.destination is not null and attempts<5
 and (locked_until is null or locked_until<now()) returning p.destination into contact;
 if contact is not null then update orders set bill_status='sending' where id=p_order_id; end if;
 return contact;
end $$;
create function public.bill_result(p_order_id uuid,p_provider_id text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare n int;
begin
 update order_private set provider_id=nullif(p_provider_id,''),locked_until=now()+interval '2 minutes',
 destination=case when nullif(p_provider_id,'') is not null then null else destination end
 where order_id=p_order_id returning attempts into n;
 update orders set bill_status=case when nullif(p_provider_id,'') is not null then 'submitted' when n>=5 then 'failed' else 'retry' end
 where id=p_order_id and bill_status='sending';
end $$;

-- Bind one provider order to one diner's served ticket. Receipt capture is idempotent.
create function public.bind_checkout(p_order_id uuid,p_gateway text,p_user uuid) returns text
language plpgsql security definer set search_path=public,pg_temp as $$
declare gateway text;
begin
 perform 1 from table_sessions s join orders o on o.session_id=s.id
 where o.id=p_order_id and o.status='served' and not o.paid_online and s.status<>'closed' for update of s;
 if not found then raise exception 'This bill cannot be paid online';end if;
 update order_private set gateway_order=coalesce(gateway_order,p_gateway)
   where order_id=p_order_id and user_id=p_user returning gateway_order into gateway;
 if gateway is null then raise exception 'Only the diner who ordered can pay this ticket';end if;
 return gateway;
end $$;
create function public.capture_checkout(p_gateway text,p_payment text,p_amount int) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare ticket orders;
begin
 select o.* into strict ticket from orders o join order_private p on p.order_id=o.id where p.gateway_order=p_gateway for update of o;
 if p_amount is distinct from ticket.total_paise or ticket.status<>'served' then raise exception 'Payment amount or order mismatch';end if;
 if ticket.paid_online then
  if not exists(select from payments where order_id=ticket.id and provider_ref=p_payment) then raise exception 'Payment conflict';end if;
  return;
 end if;
 insert into payments(restaurant_id,session_id,order_id,amount_paise,method,status,provider_ref)
 values(ticket.restaurant_id,ticket.session_id,ticket.id,p_amount,'razorpay','paid',p_payment);
 update orders set paid_online=true where id=ticket.id;
end $$;

alter function public.close_table(uuid,int,int) rename to settle_internal;
revoke execute on function public.settle_internal(uuid,int,int) from public,anon,authenticated;
create function public.close_table(p_session_id uuid,p_cash_paise int,p_tip_paise int default 0,p_method text default 'cash') returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 perform 1 from table_sessions where id=p_session_id for update;
 if p_method not in ('cash','card','upi') then raise exception 'Unknown collection method'; end if;
 if exists(select from orders o join order_private p on p.order_id=o.id where o.session_id=p_session_id
   and p.gateway_order is not null and not o.paid_online) then raise exception 'Online checkout is pending. Finish it before closing the table.';end if;
 perform settle_internal(p_session_id,p_cash_paise,p_tip_paise);
 if p_method<>'cash' then update payments set method=p_method where session_id=p_session_id and method='cash' and status='paid';end if;
end $$;
revoke execute on function public.claim_bill(uuid),public.bill_result(uuid,text),public.bind_checkout(uuid,text,uuid),public.capture_checkout(text,text,int) from public,anon,authenticated;
grant execute on function public.claim_bill(uuid),public.bill_result(uuid,text),public.bind_checkout(uuid,text,uuid),public.capture_checkout(text,text,int) to service_role;
revoke execute on function public.join_table(text,text),public.submit_order(uuid,uuid,jsonb,text,text,text,text,text,int),public.close_table(uuid,int,int,text) from public,anon;
grant execute on function public.join_table(text,text),public.submit_order(uuid,uuid,jsonb,text,text,text,text,text,int),public.close_table(uuid,int,int,text) to authenticated;

-- Admin-only QR provisioning, including new tables. Tokens are random by default.
grant update(name) on public.restaurants to authenticated;
create policy admin_rename on public.restaurants for update to authenticated
 using (tableside_private.role_at(id)='admin')
 with check (tableside_private.role_at(id)='admin' and length(trim(name)) between 1 and 42);
grant insert(label, restaurant_id) on public.tables to authenticated;
create policy admin_add_table on public.tables for insert to authenticated with check (
 tableside_private.role_at(restaurant_id)='admin' and length(trim(label)) between 1 and 40
);

create function tableside_private.demo_menu() returns void language plpgsql set search_path=public,pg_temp as $$
declare r uuid := '10000000-0000-4000-8000-000000000001';
begin
 if not exists(select from restaurants where id=r) then return;end if;
 insert into stations(id,restaurant_id,name,cooks) values
 ('30000000-0000-4000-8000-000000000003',r,'Curry',2),('30000000-0000-4000-8000-000000000004',r,'South Indian',2)
 on conflict do nothing;
 insert into menu_items (id,restaurant_id,name,station_id,price_paise,prep_minutes,spice_level,allergens,photo,cuisine,category,vegetarian,popular,description)
 select ('40000000-0000-4000-8000-'||lpad(k::text,12,'0'))::uuid,r,dish,
 (select id from stations where restaurant_id=r and name=station),price*100,prep,spice,ingredients::text[],picture,region,kind,veg,star,details
 from (values
 (5,'Butter Chicken','Curry',340,18,2,'{Milk,Cashew}',1,'North Indian','Mains',false,true,'Tandoori chicken in a silky tomato and fenugreek gravy.'),
 (1,'Paneer Tikka','Tandoor',280,12,2,'{Milk}',2,'North Indian','Starters',true,false,'Charred cottage cheese, peppers and a fresh mint chutney.'),
 (6,'Masala Dosa','South Indian',160,10,1,'{Mustard}',3,'South Indian','Breakfast',true,true,'Crisp rice crêpe, spiced potatoes and coconut chutney.'),
 (7,'Chicken Dum Biryani','Curry',360,22,2,'{Milk}',4,'South Indian','Meals',false,false,'Saffron basmati, slow-cooked chicken and crisp onions.'),
 (8,'South Indian Thali','South Indian',295,15,1,'{Milk,Mustard}',5,'South Indian','Meals',true,true,'Rice, sambar, seasonal vegetables, rasam, curd and papad.'),
 (9,'Idli Sambar','South Indian',110,7,1,'{Mustard}',6,'South Indian','Breakfast',true,false,'Steamed rice cakes with lentil stew and coconut chutney.'),
 (10,'Medu Vada','South Indian',105,8,1,'{Mustard}',7,'South Indian','Breakfast',true,false,'Two golden lentil fritters with chutney and hot sambar.'),
 (11,'Chole Bhature','Curry',195,12,2,'{Wheat,Milk}',8,'North Indian','Meals',true,false,'Punjabi chickpeas, puffed bhature, pickles and onions.'),
 (12,'Dal Makhani','Curry',255,14,1,'{Milk}',9,'North Indian','Mains',true,false,'Black lentils simmered with butter, cream and spices.'),
 (3,'Garlic Naan','Tandoor',85,6,0,'{Wheat,Milk}',10,'North Indian','Breads',true,false,'Tandoor-baked flatbread brushed with garlic butter.'),
 (13,'Aloo Paratha','Tandoor',130,10,1,'{Wheat,Milk}',11,'North Indian','Breakfast',true,false,'Potato-stuffed wheat flatbread with butter and curd.'),
 (14,'Paneer Butter Masala','Curry',310,16,1,'{Milk,Cashew}',12,'North Indian','Mains',true,false,'Soft paneer cubes in a buttery tomato and cashew curry.'),
 (2,'Mango Lassi','Drinks',120,4,0,'{Milk}',13,'Indian','Drinks',true,true,'Ripe mango, yoghurt and a pinch of cardamom.'),
 (4,'Fresh Lime Soda','Drinks',75,3,0,'{}',14,'Indian','Drinks',true,false,'Sparkling water with lime, mint and crushed ice.'),
 (15,'Gulab Jamun','Drinks',125,5,0,'{Milk,Wheat,Pistachios}',15,'North Indian','Desserts',true,false,'Warm milk dumplings soaked in rose syrup with pistachios.'),
 (16,'Filter Coffee','Drinks',80,5,0,'{Milk}',16,'South Indian','Drinks',true,false,'Strong chicory coffee with a frothy milk finish.')
 ) v(k,dish,station,price,prep,spice,ingredients,picture,region,kind,veg,star,details)
 on conflict (id) do update set photo=excluded.photo,cuisine=excluded.cuisine,category=excluded.category,
 vegetarian=excluded.vegetarian,popular=excluded.popular,description=coalesce(menu_items.description,excluded.description)
 where menu_items.restaurant_id=r and menu_items.photo is null;
end $$;
revoke all on function tableside_private.demo_menu() from public,anon,authenticated;
select tableside_private.demo_menu();
notify pgrst,'reload schema';
