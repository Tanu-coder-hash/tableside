-- Person A tables: restaurants, tables, table_sessions, session_guests, menu_items, orders, order_items, payments, reviews
create table if not exists restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz default now()
);

create table if not exists tables (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  label text not null,
  qr_token text unique not null default substr(replace(gen_random_uuid()::text, '-', ''), 1, 24)
);

create table if not exists table_sessions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  table_id uuid not null references tables(id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'billing', 'closed')),
  created_at timestamptz default now()
);

create table if not exists session_guests (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  session_id uuid not null references table_sessions(id) on delete cascade,
  user_id uuid not null,
  display_name text,
  created_at timestamptz default now(),
  unique(session_id, user_id)
);

create table if not exists menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  station_id uuid,
  name text not null,
  description text,
  price_paise int not null check (price_paise >= 0),
  spice_level int default 0 check (spice_level between 0 and 3),
  allergens text[] default '{}',
  is_available boolean default true,
  is_deal boolean default false,
  prep_minutes numeric(5,2) default 10,
  size_label text default 'Regular'
);

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  session_id uuid not null references table_sessions(id) on delete cascade,
  request_id uuid not null unique,
  status text not null default 'placed' check (status in ('placed', 'approved', 'preparing', 'ready', 'served', 'cancelled')),
  total_paise int not null default 0,
  created_at timestamptz default now()
);

create table if not exists order_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  order_id uuid not null references orders(id) on delete cascade,
  menu_item_id uuid not null references menu_items(id),
  quantity int not null check (quantity > 0),
  unit_price_paise int not null,
  status text not null default 'placed' check (status in ('placed', 'approved', 'preparing', 'ready', 'served', 'cancelled')),
  started_at timestamptz,
  ready_at timestamptz
);

create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  session_id uuid not null references table_sessions(id) on delete cascade,
  amount_paise int not null check (amount_paise > 0),
  tip_paise int not null default 0 check (tip_paise >= 0),
  method text not null check (method in ('cash', 'razorpay')),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  provider_ref text,
  created_at timestamptz default now()
);

create table if not exists reviews (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  session_id uuid not null references table_sessions(id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz default now()
);

create index if not exists idx_orders_rest_sess_status on orders(restaurant_id, session_id, status);
create index if not exists idx_order_items_rest_order on order_items(restaurant_id, order_id);
create index if not exists idx_menu_items_rest on menu_items(restaurant_id);
create index if not exists idx_table_sessions_rest_table on table_sessions(restaurant_id, table_id);