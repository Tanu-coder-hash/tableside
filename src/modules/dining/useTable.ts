import { useState, useEffect, useRef } from 'react';
import { joinTableSession } from '@/modules/menu/api';
import { createClient } from '@/shared/supabase/client';
import type { Tables } from '@/shared/types/database';

export type Dish = Tables<'menu_items'>;
export type Ticket = Pick<
  Tables<'orders'>,
  | 'ticket_no'
  | 'id'
  | 'created_at'
  | 'status'
  | 'diner'
  | 'total_paise'
  | 'eta_minutes'
  | 'paid_online'
  | 'bill_status'
  | 'delivery'
> & {
  order_items: Pick<Tables<'order_items'>, 'id' | 'quantity' | 'dish_name' | 'unit_price_paise'>[];
};
export type Visit = Awaited<ReturnType<typeof joinTableSession>>;
export const errorMessage = (e: unknown) =>
  e && typeof e === 'object' && 'message' in e
    ? String(e.message)
    : 'Could not connect. Please try again.';
export const demo =
  !process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export function useTable(token: string) {
  const [visit, setVisit] = useState<Visit>();
  const [menu, setMenu] = useState<Dish[]>([]);
  const [eta, setEta] = useState<Record<string, number>>({});
  const [orders, setOrders] = useState<Ticket[]>([]);
  const [error, setError] = useState(''),
    [closed, setClosed] = useState(false);
  const [services, setServices] = useState({
    online: false,
    email: false,
    whatsapp: false,
    whatsappFeedback: false,
    mailpit: false,
    feedback: false,
  });
  const refresh = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    if (demo) return;
    let alive = true,
      timer: ReturnType<typeof setInterval>,
      dispose = () => {};
    const deadline = setTimeout(() => {
      if (alive) setError('Table connection timed out');
    }, 18000);
    async function init() {
      try {
        const db = createClient();
        const v = await joinTableSession(token);
        if (!alive) return;

        let busy = false,
          again = false;
        async function reload() {
          if (!alive) return;
          if (busy) {
            again = true;
            return;
          }
          busy = true;
          try {
            const [session, items, estimates, tickets] = await Promise.all([
              db
                .from('table_sessions')
                .select('status')
                .eq('id', v.session_id)
                .maybeSingle()
                .throwOnError(),
              db
                .from('menu_items')
                .select('*')
                .eq('restaurant_id', v.restaurant_id)
                .order('photo', { nullsFirst: false })
                .order('name')
                .throwOnError(),
              db.rpc('get_estimates', { p_restaurant_id: v.restaurant_id }).throwOnError(),
              db
                .from('orders')
                .select(
                  'id,ticket_no,created_at,status,diner,total_paise,eta_minutes,paid_online,bill_status,delivery,order_items(id,quantity,dish_name,unit_price_paise)',
                )
                .eq('session_id', v.session_id)
                .order('created_at', { ascending: false })
                .throwOnError(),
            ]);
            if (!alive) return;
            if (!session.data || session.data.status === 'closed') {
              setClosed(true);
              setOrders([]);
              return;
            }
            setVisit(v);
            setMenu(items.data);
            setEta(
              Object.fromEntries(estimates.data.map((e) => [e.menu_item_id, e.estimate_minutes])),
            );
            setOrders(tickets.data);
            setError('');
          } catch (err) {
            if (alive) setError(errorMessage(err));
          } finally {
            clearTimeout(deadline);
            busy = false;
            if (again) {
              again = false;
              void reload();
            }
          }
        }
        refresh.current = reload;
        const ch = db.channel('dining-' + v.session_id);
        let task: ReturnType<typeof setTimeout>;
        for (const table of ['orders', 'menu_items', 'order_items', 'table_sessions']) {
          ch.on(
            'postgres_changes',
            { event: '*', schema: 'public', table, filter: 'restaurant_id=eq.' + v.restaurant_id },
            () => {
              clearTimeout(task);
              task = setTimeout(reload, 120);
            },
          );
        }
        ch.subscribe((s) => {
          if (s === 'SUBSCRIBED') void reload();
        });
        window.addEventListener('online', reload);
        window.addEventListener('focus', reload);
        timer = setInterval(reload, 12000);
        dispose = () => {
          void db.removeChannel(ch);
          clearTimeout(task);
          window.removeEventListener('online', reload);
          window.removeEventListener('focus', reload);
        };
        await reload();
      } catch (e) {
        clearTimeout(deadline);
        if (alive) setError(errorMessage(e));
      }
    }
    void init();
    return () => {
      alive = false;
      clearTimeout(deadline);
      clearInterval(timer);
      dispose();
    };
  }, [token]);
  useEffect(() => {
    if (!visit) return;
    let alive = true;
    fetch('/api/options?restaurant=' + encodeURIComponent(visit.restaurant_id))
      .then((r) => r.json())
      .then((s) => {
        if (alive) setServices(s);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [visit]);
  return { visit, menu, orders, eta, error, closed, refresh, services };
}
