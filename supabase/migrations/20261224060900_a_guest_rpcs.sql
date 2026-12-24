-- 1. join_table: joins or creates an open session for a table QR token
create or replace function join_table(p_qr_token text, p_display_name text default 'Guest')
returns jsonb language plpgsql security definer as $$
declare
  v_table record;
  v_session_id uuid;
begin
  select id, restaurant_id into v_table from tables where qr_token = p_qr_token;
  if not found then
    raise exception 'Invalid QR token';
  end if;

  select id into v_session_id
  from table_sessions
  where table_id = v_table.id and status = 'open'
  limit 1;

  if v_session_id is null then
    insert into table_sessions (restaurant_id, table_id, status)
    values (v_table.restaurant_id, v_table.id, 'open')
    returning id into v_session_id;
  end if;

  insert into session_guests (restaurant_id, session_id, user_id, display_name)
  values (v_table.restaurant_id, v_session_id, auth.uid(), p_display_name)
  on conflict (session_id, user_id) do nothing;

  return jsonb_build_object(
    'session_id', v_session_id,
    'restaurant_id', v_table.restaurant_id,
    'table_id', v_table.id
  );
end;
$$;

-- 2. place_order: idempotent via request_id, always reads prices from menu_items
create or replace function place_order(p_session_id uuid, p_items jsonb, p_request_id uuid)
returns jsonb language plpgsql security definer as $$
declare
  v_existing_id uuid;
  v_session record;
  v_order_id uuid;
  v_total int := 0;
  v_item jsonb;
  v_menu record;
begin
  -- Duplicate protection: return existing order if double-tapped
  select id, total_paise into v_existing_id, v_total from orders where request_id = p_request_id;
  if found then
    return jsonb_build_object('order_id', v_existing_id, 'total_paise', v_total, 'duplicate', true);
  end if;

  select * into v_session from table_sessions where id = p_session_id and status = 'open';
  if not found then
    raise exception 'Session is not open';
  end if;

  insert into orders (restaurant_id, session_id, request_id, status)
  values (v_session.restaurant_id, v_session.id, p_request_id, 'placed')
  returning id into v_order_id;

  -- Never trust prices from the phone
  for v_item in select * from jsonb_array_elements(p_items) loop
    select id, price_paise, is_available into v_menu
    from menu_items
    where id = (v_item->>'menu_item_id')::uuid
      and restaurant_id = v_session.restaurant_id;

    if not found or not v_menu.is_available then
      raise exception 'Item unavailable';
    end if;

    insert into order_items (restaurant_id, order_id, menu_item_id, quantity, unit_price_paise, status)
    values (v_session.restaurant_id, v_order_id, v_menu.id, (v_item->>'quantity')::int, v_menu.price_paise, 'placed');

    v_total := v_total + (v_menu.price_paise * (v_item->>'quantity')::int);
  end loop;

  update orders set total_paise = v_total where id = v_order_id;
  return jsonb_build_object('order_id', v_order_id, 'total_paise', v_total, 'duplicate', false);
end;
$$;