-- pgbench script for a seeded local project with at least one staff member.
begin read only;
select set_config('request.jwt.claim.sub', user_id::text, true) from public.staff
where restaurant_id='10000000-0000-4000-8000-000000000001' limit 1;
set local role authenticated;
select * from public.get_estimates('10000000-0000-4000-8000-000000000001');
select s.id,o.status,count(i.id) from public.table_sessions s
 left join public.orders o on o.session_id=s.id left join public.order_items i on i.order_id=o.id
 where s.restaurant_id='10000000-0000-4000-8000-000000000001' and s.status <> 'closed' group by s.id,o.status;
commit;
