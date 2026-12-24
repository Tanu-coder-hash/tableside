create table if not exists public.waiter_calls (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.table_sessions(id) on delete cascade,
  reason text not null default 'Assistance requested',
  status text not null default 'open',
  created_at timestamptz not null default now()
);

alter table public.waiter_calls enable row level security;

create or replace function public.call_waiter(
  p_session_id uuid,
  p_reason text default 'Assistance requested'
)
returns public.waiter_calls
language plpgsql
security definer
set search_path = public
as $$
declare
  v_call public.waiter_calls;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  insert into public.waiter_calls (session_id, reason)
  values (p_session_id, coalesce(nullif(trim(p_reason), ''), 'Assistance requested'))
  returning * into v_call;

  return v_call;
end;
$$;

grant execute on function public.call_waiter(uuid, text) to authenticated;