import { deliver, dispatchNotices } from '@/modules/billing/messages';
import { admin, identity, sweepCheckouts } from '@/modules/billing/server';
import { ticketNumber, money } from '@/modules/service/api';

async function sendBill(ticket: string) {
  const db = admin();
  const { data: order } = await db
    .from('orders')
    .select(
      'id,ticket_no,total_paise,delivery,paid_online,restaurants(name),table_sessions(tables(label)),order_items(dish_name,quantity,unit_price_paise)',
    )
    .eq('id', ticket)
    .eq('status', 'served')
    .single()
    .throwOnError();
  const { data: destination } = await db.rpc('claim_bill', { p_order_id: ticket }).throwOnError();
  if (!destination) return 'skipped';
  let id: string | null = null;
  try {
    const hotel = order.restaurants.name.replace(/[\r\n]+/g, ' ');
    const items = order.order_items.map(
      (i) => i.quantity + ' × ' + i.dish_name + '   ' + money(i.quantity * i.unit_price_paise),
    );
    const table = order.table_sessions.tables.label;
    const total = money(order.total_paise);
    const ref = ticketNumber(order.ticket_no);
    const subject = hotel + ' · Bill #' + ref;
    const text = [
      hotel,
      table + ' · Order #' + ref,
      '',
      ...items,
      '',
      'Total: ' + total,
      order.paid_online
        ? 'Paid online'
        : 'Bill issued on service. Please settle any outstanding amount with your waiter.',
      'Thank you for dining with us.',
    ].join('\n');
    id = await deliver('bill', 'bill-' + ticket, destination, {
      subject,
      text,
      args: [hotel, ref, table, items.join(', '), total],
    });
  } catch {
    /* No contact or provider response belongs in the logs. */
  }
  await db.rpc('bill_result', { p_order_id: ticket, p_provider_id: id ?? '' }).throwOnError();
  return id ? 'submitted' : 'retry';
}
async function dispatch(req: Request) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY)
    return new Response('Billing is not configured', { status: 503 });
  try {
    const db = admin();
    const cron =
      !!process.env.CRON_SECRET &&
      req.headers.get('authorization') === 'Bearer ' + process.env.CRON_SECRET;
    const scope: { p_restaurant?: string } = {};
    if (!cron) {
      const user = await identity(req);
      if (!user) return new Response(null, { status: 401 });
      const { data: staff } = await db
        .from('staff')
        .select('restaurant_id')
        .eq('user_id', user)
        .in('role', ['waiter', 'admin'])
        .maybeSingle()
        .throwOnError();
      if (!staff) return new Response(null, { status: 403 });
      scope.p_restaurant = staff.restaurant_id;
    }
    const { data } = await db.rpc('pending_bills', scope).throwOnError();
    const [bills, notices, checkoutErrors] = await Promise.all([
      Promise.allSettled(data.map((o) => sendBill(o.id))),
      dispatchNotices(scope),
      cron ? sweepCheckouts() : 0,
    ]);
    const results = bills.map((r) => (r.status === 'fulfilled' ? r.value : 'retry'));
    return Response.json(
      { results, notices, checkoutErrors },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return new Response('Billing queue unavailable', { status: 503 });
  }
}
export async function POST(req: Request) {
  return dispatch(req);
}
export async function GET(req: Request) {
  return dispatch(req);
}
