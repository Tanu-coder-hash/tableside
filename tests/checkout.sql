-- Run on a migrated local database. Fixtures roll back even on success.
begin;
do $test$
declare
 r uuid:=gen_random_uuid(); manager uuid:=gen_random_uuid(); guest uuid:=gen_random_uuid();
 token text:=gen_random_uuid()::text; visit uuid; ticket_id uuid; item uuid; dish uuid:=gen_random_uuid();
 cart jsonb; gateway text:='order_'||replace(gen_random_uuid()::text,'-','');
begin
 insert into auth.users(id) values(manager),(guest);
 insert into restaurants(id,name) values(r,'Checkout test');
 insert into tables(restaurant_id,label,qr_token) values(r,'Table 05',token);
 insert into staff(restaurant_id,role,user_id,display_name) values(r,'admin',manager,'Manager');
 insert into menu_items(id,name,restaurant_id,stock,price_paise) values(dish,'Dosa',r,2,9000);
 cart:=jsonb_build_array(jsonb_build_object('menu_item_id',dish,'quantity',1));
 set local role authenticated;
 assert not has_function_privilege('authenticated','public.expire_checkout(uuid,text)','EXECUTE');
 assert not has_function_privilege('authenticated','public.capture_checkout(text,text,int)','EXECUTE');
 perform set_config('request.jwt.claim.sub',guest::text,true);
 visit:=(join_table(token)->>'session_id')::uuid;
 ticket_id:=(submit_order(visit,gen_random_uuid(),cart,'Guest','','razorpay','email','diner@example.org',9000,true,false)->>'order_id')::uuid;
 assert (select status='awaiting_payment' from orders where id=ticket_id);
 perform set_config('request.jwt.claim.sub',manager::text,true);
 begin
  perform set_order_status(ticket_id,'approved');
  raise exception 'Kitchen accepted unpaid checkout';
 exception when raise_exception then if sqlerrm not like 'This ticket%' then raise;end if;end;
 reset role;
 assert not exists(select from tableside_private.notices where ticket=ticket_id and due_at is not null);
 assert bind_checkout(ticket_id,gateway,guest)=gateway;
 perform capture_checkout(gateway,'pay_'||gateway,9000);
 perform capture_checkout(gateway,'pay_'||gateway,9000);
 assert (select paid_online and status='placed' from orders where id=ticket_id);
 assert (select count(*) from payments where order_id=ticket_id)=1;
 assert (select count(*) from tableside_private.notices where ticket=ticket_id and due_at is not null)=2;
 begin
  perform set_order_status(ticket_id,'cancelled');
  raise exception 'Cancelled prepaid ticket';
 exception when raise_exception then if sqlerrm not like 'Paid online.%' then raise;end if;end;
 perform set_order_status(ticket_id,'approved');
 select id into strict item from order_items where order_id=ticket_id;
 perform set_item_status(item,'preparing');
 perform set_item_status(item,'ready');
 perform set_order_status(ticket_id,'served');
 assert claim_bill(ticket_id)='diner@example.org';
 perform set_config('request.jwt.claim.sub',guest::text,true);
 ticket_id:=(submit_order(visit,gen_random_uuid(),cart,'Guest','','razorpay','screen','',9000)->>'order_id')::uuid;
 gateway:=gateway||'late';
 assert bind_checkout(ticket_id,gateway,guest)=gateway;
 assert not expire_checkout(ticket_id,gateway);
 update orders set created_at=now()-interval '25 minutes' where id=ticket_id;
 assert expire_checkout(ticket_id,gateway);
 assert not record_capture(gateway,'pay_'||gateway,9000,r);
 assert not record_capture(gateway,'pay_'||gateway,9000,r);
 assert (select count(*) from tableside_private.late_payments where ticket=ticket_id)=1;
 assert not exists(select from payments where order_id=ticket_id);
 assert (select stock=1 from menu_items where id=dish);
 perform set_config('request.jwt.claim.sub',manager::text,true);
 assert jsonb_array_length(owner_snapshot()->'late_payments')=1;
 perform close_table(visit,0);
end $test$;
rollback;
