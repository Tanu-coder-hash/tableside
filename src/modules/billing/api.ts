import { createClient } from '@/shared/supabase/client';

export interface BillItem {
  id: string;
  order_id: string;
  menu_item_id: string;
  quantity: number;
  unit_price_paise: number;
  status: string;
  menu_items: {
    name: string;
  } | null;
}

export async function fetchSessionBillItems(sessionId: string): Promise<BillItem[]> {
  const supabase = createClient();

  const { data: orders, error: ordErr } = await supabase
    .from('orders')
    .select('id')
    .eq('session_id', sessionId)
    .neq('status', 'cancelled');

  if (ordErr) throw ordErr;
  if (!orders || orders.length === 0) return [];

  const orderIds = orders.map((o) => o.id);

  const { data: items, error: itemErr } = await supabase
    .from('order_items')
    .select('id, order_id, menu_item_id, quantity, unit_price_paise, status, menu_items(name)')
    .in('order_id', orderIds)
    .neq('status', 'cancelled');

  if (itemErr) throw itemErr;
  return (items ?? []) as unknown as BillItem[];
}

export async function callWaiter(sessionId: string, reason: string) {
  const supabase = createClient();
  const { data, error } = await (supabase.rpc as unknown as (
    fn: string,
    args: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string } | null }>)(
    'call_waiter',
    {
      p_session_id: sessionId,
      p_reason: reason,
    }
  );
  if (error) throw error;
  return data;
}
