import { admin, identity, onlineAt, razor, reconcile } from '@/modules/billing/server';
export async function POST(req: Request) {
  try {
    const user = await identity(req);
    if (!user) return Response.json({ error: 'Sign in first' }, { status: 401 });
    const { ticket } = await req.json();
    const db = admin();
    const { data: o } = await db
      .from('order_private')
      .select('gateway_order,orders(restaurant_id,total_paise,status,paid_online)')
      .eq('order_id', ticket)
      .eq('user_id', user)
      .maybeSingle()
      .throwOnError();
    if (
      !o ||
      !o.orders ||
      (!o.orders.paid_online && !['served', 'awaiting_payment'].includes(o.orders.status))
    )
      return Response.json(
        { error: 'This ticket is unavailable for payment. Check My orders.' },
        { status: 403 },
      );
    if (!onlineAt(o.orders.restaurant_id))
      return Response.json({ error: 'Please pay this restaurant at the table.' }, { status: 403 });
    if (o.orders.paid_online) return Response.json({ paid: true });
    if (o.gateway_order) {
      const payments = await razor('orders/' + o.gateway_order + '/payments');
      const captured = payments.items.find((p: { status: string }) => p.status === 'captured');
      if (captured) {
        await reconcile(o.gateway_order, captured.id);
        return Response.json({ paid: true });
      }
      if (payments.items.some((p: { status: string }) => p.status === 'authorized'))
        return Response.json(
          { error: 'Payment processing. Please wait for verification.' },
          { status: 409 },
        );
    }
    const amount = o.orders.total_paise;
    if (amount < 100) throw Error('Below minimum');
    const ref =
      o.gateway_order ?? (await razor('orders', { amount, currency: 'INR', receipt: ticket })).id;
    const { data: id } = await db
      .rpc('bind_checkout', { p_order_id: ticket, p_user: user, p_gateway: ref })
      .throwOnError();
    return Response.json({ id, amount, key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID });
  } catch {
    return Response.json(
      { error: 'Unable to open checkout. Check with staff before retrying.' },
      { status: 400 },
    );
  }
}
