import { createClient } from '@supabase/supabase-js';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Database } from '@/shared/types/database';
export function admin() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
export async function identity(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) return null;
  const { data } = await admin().auth.getUser(token);
  return data.user?.id;
}
export function capabilities() {
  const db = !!process.env.SUPABASE_SERVICE_ROLE_KEY;
  const mailpit = !!(
    db &&
    process.env.MAILPIT_URL &&
    /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(process.env.MAILPIT_URL)
  );
  return {
    online: !!(
      db &&
      process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID &&
      process.env.RAZORPAY_KEY_SECRET &&
      process.env.RAZORPAY_WEBHOOK_SECRET
    ),
    email: mailpit || !!(db && process.env.RESEND_API_KEY && process.env.BILL_FROM),
    mailpit,
    whatsappFeedback: !!process.env.WHATSAPP_FEEDBACK_TEMPLATE,
    whatsapp: !!(
      db &&
      process.env.WHATSAPP_TOKEN &&
      process.env.WHATSAPP_PHONE_ID &&
      process.env.WHATSAPP_TEMPLATE &&
      process.env.WHATSAPP_CONFIRMATION_TEMPLATE &&
      process.env.WHATSAPP_RECEIPT_TEMPLATE
    ),
  };
}
// One merchant account per deployment. Other venues may still take payment at the table.
export function onlineAt(restaurant: string | null) {
  return !!restaurant && restaurant === process.env.RAZORPAY_RESTAURANT_ID && capabilities().online;
}
export function validSignature(input: string, secret: string | undefined, signature: string) {
  if (!secret || !signature || !/^[a-f0-9]{64}$/.test(signature)) return false;
  return timingSafeEqual(
    createHmac('sha256', secret).update(input).digest(),
    Buffer.from(signature, 'hex'),
  );
}
export async function razor(path: string, body?: object) {
  if (!capabilities().online) throw Error('Missing payment settings');
  const auth = Buffer.from(
    process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID + ':' + process.env.RAZORPAY_KEY_SECRET,
  ).toString('base64');
  const r = await fetch('https://api.razorpay.com/v1/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw Error('Payment provider unavailable');
  return r.json();
}
export async function reconcile(order: string, id: string, webhook = false) {
  if (!/^order_[a-zA-Z0-9]+$/.test(order) || !/^pay_[a-zA-Z0-9]+$/.test(id))
    throw Error('Invalid payment');
  const payment = await razor('payments/' + id);
  if (
    payment.status !== 'captured' ||
    payment.currency !== 'INR' ||
    payment.order_id !== order ||
    payment.id !== id
  )
    throw Error('Payment not captured');
  const { data } = await admin()
    .rpc('record_capture', {
      p_gateway: order,
      p_payment: id,
      p_amount: payment.amount,
      p_merchant: process.env.RAZORPAY_RESTAURANT_ID!,
    })
    .throwOnError();
  if (!data && !webhook) throw Error('Contact staff about a late payment');
}

// Handle lost browser callbacks before releasing stock. Fail closed on provider errors.
export async function sweepCheckouts() {
  const db = admin();
  const { data } = await db
    .from('orders')
    .select('id,restaurant_id,order_private(gateway_order)')
    .eq('status', 'awaiting_payment')
    .lt('created_at', new Date(Date.now() - 20 * 60000).toISOString())
    .order('created_at')
    .limit(10)
    .throwOnError();
  const settled = await Promise.allSettled(
    data.map(async (ticket) => {
      const gateway = ticket.order_private?.gateway_order ?? null;
      if (gateway) {
        if (!onlineAt(ticket.restaurant_id)) throw Error('Merchant unavailable');
        const { items } = await razor('orders/' + gateway + '/payments');
        const captured = items.find((p: { status: string }) => p.status === 'captured');
        if (captured) return reconcile(gateway, captured.id);
        if (items.some((p: { status: string }) => p.status !== 'failed'))
          throw Error('Payment still pending');
      }
      await db.rpc('expire_checkout', { p_ticket: ticket.id, p_gateway: gateway }).throwOnError();
    }),
  );
  return settled.filter((s) => s.status === 'rejected').length;
}
