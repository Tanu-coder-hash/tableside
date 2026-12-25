-- Upgrade only the original, predictable seed links. Existing custom QR tokens stay valid.
update public.tables set qr_token = default
where restaurant_id = '10000000-0000-4000-8000-000000000001'
  and qr_token ~ '^demo-[1-9]$';

-- A single short reference shared by the guest, kitchen, floor and delivered bill.
alter table public.orders add column ticket_no bigint generated always as identity unique;

-- Only submit_order writes the authenticated diner into order_private. Restrict the legacy
-- insert helper to the owner of the security-definer wrapper so it cannot bypass this step.
revoke execute on function public.place_order(uuid,jsonb,uuid) from public, anon, authenticated;

create function tableside_private.owns_ticket(ticket uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.order_private p where p.order_id = ticket and p.user_id = auth.uid()
  )
$$;
revoke execute on function tableside_private.owns_ticket(uuid) from public, anon;
grant execute on function tableside_private.owns_ticket(uuid) to authenticated;

-- session_lines already reads through orders. The same rule therefore covers the detail
-- rows, embedded PostgREST queries and Realtime. Access ends when the waiter closes the visit.
alter policy session_orders on public.orders using (
  tableside_private.role_at(restaurant_id) is not null
  or (tableside_private.joined(session_id, restaurant_id) and tableside_private.owns_ticket(id))
);
notify pgrst, 'reload schema';
