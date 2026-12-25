import { createClient } from '@/shared/supabase/client';
type Checkout = new (options: Record<string, unknown>) => { open: () => void };
declare global {
  interface Window {
    Razorpay?: Checkout;
  }
}
async function post(route: string, body: object) {
  const {
    data: { session },
  } = await createClient().auth.getSession();
  const res = await fetch('/api/razorpay/' + route, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + session?.access_token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(35000),
  });
  const json = await res.json();
  if (!res.ok) throw Error(json.error || 'Payment unavailable');
  return json;
}
export async function payOnline(ticket: string) {
  if (!window.Razorpay)
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      const timer = setTimeout(
        () => reject(Error('Checkout timed out. Resume in My orders.')),
        15000,
      );
      script.onload = () => {
        clearTimeout(timer);
        resolve();
      };
      script.onerror = () =>
        reject(Error('Could not load Razorpay. Please check your connection.'));
      document.body.append(script);
    });
  const R = window.Razorpay;
  if (!R) throw Error('Razorpay unavailable');
  const order = await post('order', { ticket });
  if (order.paid) return;
  // A modal dialog makes provider iframes outside it inert. Restore the bill on return.
  const bill = document.querySelector<HTMLDialogElement>('dialog.sheet[open]');
  bill?.close();
  try {
    await new Promise<void>((resolve, reject) => {
      const r = new R({
        key: order.key,
        amount: order.amount,
        currency: 'INR',
        order_id: order.id,
        name: 'TableSide',
        theme: { color: '#153f31' },
        handler: (result: object) => post('verify', result).then(() => resolve(), reject),
        modal: {
          ondismiss: () =>
            reject(Error('Checkout paused. Resume in My orders or from your served bill.')),
        },
      });
      r.open();
    });
  } finally {
    if (bill?.isConnected && !bill.open) bill.showModal();
  }
}
