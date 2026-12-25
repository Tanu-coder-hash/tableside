import { browserEndpoint } from '@/shared/supabase/url';
import { createClient } from '@supabase/supabase-js';
import type { Database, Tables } from '@/shared/types/database';

export function staffClient() {
  const url = browserEndpoint(),
    key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient<Database>(url, key, {
    auth: {
      storageKey: 'tableside-staff-' + new URL(url).host,
      detectSessionInUrl: false,
    },
  });
}
export type Client = NonNullable<ReturnType<typeof staffClient>>;
export type Profile = Tables<'staff'> & { restaurants: { name: string } | null };

export async function loadBoard(db: Client, id: string) {
  const [tables, sessions, menu, stations, estimates] = await Promise.all([
    db
      .from('tables')
      .select('id,label,qr_token')
      .eq('restaurant_id', id)
      .order('label')
      .throwOnError(),
    db
      .from('table_sessions')
      .select(
        `
   id,table_id,created_at,status,
   orders(id,ticket_no,status,created_at,total_paise,diner,instructions,pay_choice,bill_status,paid_online,delivery,eta_minutes,order_items(id,order_id,dish_name,menu_item_id,quantity,status,started_at,unit_price_paise)),
   waiter_calls(id,reason,status,created_at),payments(status,amount_paise,tip_paise)
  `,
      )
      .eq('restaurant_id', id)
      .neq('status', 'closed')
      .order('created_at')
      .throwOnError(),
    db.from('menu_items').select('*').eq('restaurant_id', id).order('name').throwOnError(),
    db.from('stations').select('*').eq('restaurant_id', id).order('name').throwOnError(),
    db.rpc('get_estimates', { p_restaurant_id: id }).throwOnError(),
  ]);
  const seats = tables.data.map((t) => ({
    ...t,
    session: sessions.data.find((s) => s.table_id === t.id),
  }));
  const orders = seats
    .flatMap((t) => (t.session?.orders ?? []).map((o) => ({ ...o, label: t.label })))
    .sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''));
  const calls = seats
    .flatMap((t) =>
      (t.session?.waiter_calls ?? [])
        .filter((c) => c.status === 'open')
        .map((c) => ({ ...c, label: t.label, sessionId: t.session!.id })),
    )
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const dishes = new Map(menu.data.map((d) => [d.id, d]));
  const pulse = new Map(estimates.data.map((e) => [e.menu_item_id, e]));
  return { seats, orders, calls, dishes, pulse, menu: menu.data, stations: stations.data };
}
export type Board = Awaited<ReturnType<typeof loadBoard>>;
export type Screen = 'staff' | 'kitchen' | 'admin' | 'tables';
export type Action = (op: () => PromiseLike<unknown>) => Promise<boolean>;
export type Props = { board: Board; db: Client; run: Action; profile: Profile };
export const money = (p: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(p / 100);
export function elapsed(start: string | null, now: number) {
  const seconds = start ? Math.max(0, Math.floor((now - Date.parse(start)) / 1000)) : 0;
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

export function ticketNumber(number: number) {
  return String(number).padStart(3, '0');
}
