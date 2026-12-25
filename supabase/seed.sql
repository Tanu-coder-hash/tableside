-- Local demo only. No account passwords. Assign staff after creating confirmed Auth users.
insert into public.restaurants(id,name) values ('10000000-0000-4000-8000-000000000001','Cedar & Spice') on conflict do nothing;
insert into public.tables(id,restaurant_id,label)
  select ('20000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'10000000-0000-4000-8000-000000000001',
  'Table '||lpad(n::text,2,'0') from generate_series(1,9) n on conflict do nothing;
insert into public.stations(id,restaurant_id,name,cooks) values
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Tandoor',2),
 ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Drinks',1)
on conflict do nothing;
insert into public.menu_items(id,restaurant_id,name,station_id,price_paise,prep_minutes,spice_level,allergens,is_deal)
values
 ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Paneer tikka','30000000-0000-4000-8000-000000000001',28000,12,2,'{Milk}',true),
 ('40000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Mango lassi','30000000-0000-4000-8000-000000000002',12000,4,0,'{Milk}',false),
 ('40000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','Garlic naan','30000000-0000-4000-8000-000000000001',8500,6,0,'{Wheat,Milk}',false),
 ('40000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','Lime soda','30000000-0000-4000-8000-000000000002',7500,3,0,'{}',false)
on conflict do nothing;

select tableside_private.demo_menu();
