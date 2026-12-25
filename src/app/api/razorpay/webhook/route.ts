import { validSignature, reconcile } from '@/modules/billing/server';
export async function POST(req: Request) {
  const body = await req.text();
  if (
    !validSignature(
      body,
      process.env.RAZORPAY_WEBHOOK_SECRET,
      req.headers.get('x-razorpay-signature') || '',
    )
  )
    return new Response('Invalid signature', { status: 401 });
  try {
    const event = JSON.parse(body);
    if (event.event === 'payment.captured') {
      const p = event.payload.payment.entity;
      await reconcile(p.order_id, p.id, true);
    }
    return new Response('OK');
  } catch {
    return new Response('Retry capture', { status: 503 });
  }
}
