-- Run on a migrated and seeded, isolated development database as postgres. Always rolls back.
begin;
do $test$
declare
  location uuid := '10000000-0000-4000-8000-000000000001';
  other uuid := gen_random_uuid();
  companion uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  cook uuid := gen_random_uuid();
  server_id uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  request uuid := gen_random_uuid();
  session_key uuid;
  order_key uuid;
  line_key uuid;
  call_key uuid;
  dish uuid := '40000000-0000-4000-8000-000000000001';
  cart jsonb := jsonb_build_array(jsonb_build_object('menu_item_id',dish,'quantity',2));
  token text := gen_random_uuid()::text;
  result jsonb;
begin
  insert into auth.users(id) values(guest),(companion),(cook),(server_id),(outsider);
  insert into public.restaurants(id,name) values(other,'Other location');
  insert into public.staff(user_id,restaurant_id,display_name,role)
    values(cook,location,'Cook','kitchen'),(server_id,location,'Waiter','waiter'),(outsider,other,'Elsewhere','admin');
  insert into public.tables(restaurant_id,label,qr_token) values(location,'Test',token);
  update public.menu_items set price_paise=28000,prep_minutes=12,is_available=true where id=dish;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',guest::text,true);
  session_key := (public.join_table(token)->>'session_id')::uuid;
  result := public.submit_order(session_key,request,cart,'Asha','No onions','cash','email','test@example.com',56000);
  assert not has_table_privilege('authenticated','public.order_private','SELECT');
  assert not has_function_privilege('authenticated','public.claim_bill(uuid)','EXECUTE');
  order_key := (result->>'order_id')::uuid;
  assert (result->>'total_paise')::integer=56000,'price mismatch';
  assert not has_function_privilege('authenticated','public.place_order(uuid,jsonb,uuid)','EXECUTE');
  assert public.submit_order(session_key,request,cart,'Asha','No onions','cash','email','test@example.com',56000)->>'duplicate'='true','retry duplicated';
  assert (select count(*) from public.orders where session_id=session_key)=1;
  select id into strict line_key from public.order_items where order_id=order_key;
  assert (select ticket_no from public.orders where id=order_key)>0;
  perform set_config('request.jwt.claim.sub',companion::text,true);
  assert (public.join_table(token)->>'session_id')::uuid=session_key;
  assert not exists(select from public.orders where session_id=session_key),'Shared private tickets';
  assert not exists(select from public.order_items where id=line_key),'Shared private dishes';
  perform set_config('request.jwt.claim.sub',guest::text,true);
  call_key := (public.call_waiter(session_key,'Water')).id;
  begin
    perform public.set_order_status(order_key,'approved');
    raise exception 'Guest approved an order';
  exception when raise_exception then if sqlerrm <> 'Kitchen access required' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  assert not exists(select from public.orders where id=order_key);
  assert not exists(select from public.waiter_calls where id=call_key);
  assert not exists(select from public.get_estimates(location));
  update public.menu_items set is_available=false where id=dish;
  assert not found,'Cross-restaurant update';
  perform set_config('request.jwt.claim.sub',server_id::text,true);
  perform public.resolve_request(call_key);
  perform set_config('request.jwt.claim.sub',cook::text,true);
  perform public.set_order_status(order_key,'approved');
  perform set_config('request.jwt.claim.sub',server_id::text,true);
  assert (select estimate_minutes from public.get_estimates(location) where menu_item_id=dish)>=24;
  begin
    perform public.close_table(session_key,56000);
    raise exception 'Closed early';
  exception when raise_exception then if sqlerrm <> 'Serve or cancel outstanding orders first' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',cook::text,true);
  perform public.set_item_status(line_key,'preparing');
  reset role;
  update public.order_items set started_at=clock_timestamp()-interval '7 minutes' where id=line_key;
  set local role authenticated;
  perform public.set_item_status(line_key,'ready');
  assert (select prep_minutes from public.menu_items where id=dish) between 10.99 and 11.01;
  assert (select status from public.orders where id=order_key)='ready';
  perform set_config('request.jwt.claim.sub',server_id::text,true);
  perform public.set_order_status(order_key,'served');
  reset role;
  assert public.claim_bill(order_key)='test@example.com';
  assert public.claim_bill(order_key) is null;
  perform public.bill_result(order_key,'local-example');
  assert (select destination is null from public.order_private where order_id=order_key);
  set local role authenticated;
  begin
    perform public.close_table(session_key,1);
    raise exception 'Accepted stale cash amount';
  exception when raise_exception then if sqlerrm not like 'Balance changed.%' then raise; end if; end;
  -- Roll back this online scenario separately to exercise both settlement paths.
  reset role;
  begin
    assert public.bind_checkout(order_key,'order_demo',guest)='order_demo';
    assert public.bind_checkout(order_key,'order_retry',guest)='order_demo';
    begin
      perform public.capture_checkout('order_demo','pay_demo',55999);
      raise exception 'Accepted wrong provider amount';
    exception when raise_exception then if sqlerrm <> 'Payment amount or order mismatch' then raise; end if; end;
    set local role authenticated;
    begin
      perform public.close_table(session_key,56000);
      raise exception 'Collected twice';
    exception when raise_exception then if sqlerrm not like 'Online checkout is pending.%' then raise; end if; end;
    reset role;
    perform public.capture_checkout('order_demo','pay_demo',56000);
    perform public.capture_checkout('order_demo','pay_demo',56000);
    assert (select count(*) from public.payments where order_id=order_key)=1;
    set local role authenticated;
    perform public.close_table(session_key,0);
    raise exception using errcode='Z0001';
  exception when sqlstate 'Z0001' then null; end;
  set local role authenticated;
  perform public.close_table(session_key,56000,500);
  assert (select status from public.table_sessions where id=session_key)='closed';
  assert (select amount_paise from public.payments where session_id=session_key)=56500;
  assert (select status from public.waiter_calls where id=call_key)='resolved';
  perform set_config('request.jwt.claim.sub',guest::text,true);
  assert not exists(select from public.orders where id=order_key),'Closed session still visible';
  reset role;
end
$test$;
rollback;
