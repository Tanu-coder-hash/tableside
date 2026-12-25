import { admin, identity, reconcile, validSignature } from '@/modules/billing/server';
export async function POST(req: Request) {
  try {
    const {
      razorpay_order_id: order,
      razorpay_payment_id: id,
      razorpay_signature: sig,
    } = await req.json();
    if (!validSignature(order + '|' + id, process.env.RAZORPAY_KEY_SECRET, sig)) throw Error();
    const user = await identity(req);
    if (!user) throw Error();
    await admin()
      .from('order_private')
      .select('order_id')
      .eq('gateway_order', order)
      .eq('user_id', user)
      .single()
      .throwOnError();
    await reconcile(order, id);
    return Response.json({ verified: true });
  } catch {
    return Response.json(
      { error: 'Capture is unconfirmed. Check your bill before trying again.' },
      { status: 400 },
    );
  }
}
