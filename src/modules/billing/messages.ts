import { admin, capabilities } from './server';
import { money, ticketNumber } from '@/modules/service/api';

type Body = { subject: string; text: string; args: string[] };
type Kind = 'confirmation' | 'receipt' | 'feedback' | 'assistance' | 'concern' | 'report' | 'bill';
type Notice = {
  id: string;
  kind: Exclude<Kind, 'bill'>;
  attempts: number;
  destination: string;
  details: {
    hotel: string;
    label: string;
    number: number;
    total: number;
    eta: number;
    code: string;
    reason: string;
    rating: number;
    comment: string;
    date: string;
    orders: number;
    sales: number;
    tips: number;
  };
};

export function feedbackBase() {
  const configured = process.env.NEXT_PUBLIC_DINING_URL;
  if (configured) {
    try {
      const base = new URL(configured);
      if (base.protocol === 'https:' || (base.protocol === 'http:' && capabilities().mailpit))
        return base.origin;
    } catch {}
  }
  if (capabilities().mailpit) return 'http://localhost:' + (process.env.PORT || '3000');
  return '';
}

function message(job: Notice): Body {
  const d = job.details;
  const hotel = d.hotel.replace(/[\r\n]/g, ' ');
  const ref = ticketNumber(d.number);
  const body = (subject: string, text: string, args: string[]) => ({
    subject: hotel + ' · ' + subject,
    text: hotel + '\n\n' + text,
    args: [hotel, ...args],
  });
  switch (job.kind) {
    case 'confirmation':
      return body(
        'Order #' + ref + ' received',
        d.label + ' · Order #' + ref + ' received. Estimated wait is ' + d.eta + ' minutes.',
        [ref, d.label, String(d.eta)],
      );
    case 'receipt':
      return body(
        'Payment receipt #' + ref,
        d.label +
          ' · Order #' +
          ref +
          '\nPaid in full for food and drinks · ' +
          money(d.total) +
          '\nAny shared tip is separate. Thank you for dining with us.',
        [ref, d.label, money(d.total)],
      );
    case 'feedback': {
      const origin = feedbackBase();
      if (!origin) throw Error('Feedback URL missing');
      const link = origin + '/feedback/' + d.code;
      return body(
        'How was your meal?',
        'Share your experience with the restaurant. This private link is valid for seven days.\n' +
          link,
        [link],
      );
    }
    case 'assistance':
      return body('Waiter requested', d.label + ' · ' + d.reason, [d.label, d.reason]);
    case 'concern':
      return body(
        'Guest feedback',
        d.label + ' · ' + d.rating + '/5\n' + (d.comment || 'No comment'),
        [d.label, String(d.rating), d.comment || 'No comment'],
      );
    case 'report':
      return body(
        'Sales report · ' + d.date,
        [
          d.date + ' · 11 pm IST snapshot',
          d.orders + ' orders',
          'Sales ' + money(d.sales),
          'Tips ' + money(d.tips),
        ].join('\n'),
        [d.date, String(d.orders), money(d.sales), money(d.tips)],
      );
  }
}

// Only trusted database events supply the destination and message fields.
export async function deliver(kind: Kind, key: string, to: string, content: Body) {
  const settings = capabilities();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let url: string, payload: object;
  if (!to.includes('@')) {
    const template =
      kind === 'bill'
        ? process.env.WHATSAPP_TEMPLATE
        : process.env['WHATSAPP_' + kind.toUpperCase() + '_TEMPLATE'];
    if (!template || !settings.whatsapp) return '';
    url =
      'https://graph.facebook.com/' +
      (process.env.WHATSAPP_API_VERSION || 'v23.0') +
      '/' +
      process.env.WHATSAPP_PHONE_ID +
      '/messages';
    headers.Authorization = 'Bearer ' + process.env.WHATSAPP_TOKEN;
    payload = {
      messaging_product: 'whatsapp',
      to: to.slice(1),
      type: 'template',
      template: {
        name: template,
        language: { code: process.env.WHATSAPP_LANGUAGE || 'en_US' },
        components: [
          {
            type: 'body',
            parameters: content.args.map((s) => ({
              type: 'text',
              text: s.replace(/\s+/g, ' ').trim(),
            })),
          },
        ],
      },
    };
  } else if (settings.mailpit) {
    url = process.env.MAILPIT_URL + '/api/v1/send';
    payload = {
      From: { Email: 'bills@tableside.example' },
      To: [{ Email: to }],
      Subject: content.subject,
      Text: content.text,
    };
  } else {
    if (!settings.email) return '';
    url = 'https://api.resend.com/emails';
    headers.Authorization = 'Bearer ' + process.env.RESEND_API_KEY;
    headers['Idempotency-Key'] = key;
    payload = {
      from: process.env.BILL_FROM,
      to: [to],
      subject: content.subject,
      text: content.text,
    };
  }
  const r = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) return '';
  const json = await r.json();
  return String(json.messages?.[0]?.id || json.id || json.ID || '');
}

export async function dispatchNotices(scope: { p_restaurant?: string }) {
  const db = admin();
  const { data } = await db.rpc('claim_notices', scope).throwOnError();
  const jobs = data as unknown as Notice[];
  const sent = await Promise.allSettled(
    jobs.map(async (job) => {
      let provider = '';
      try {
        provider = await deliver(job.kind, job.id, job.destination, message(job));
      } catch {
        /* Retry via persisted lease. */
      }
      await db
        .rpc('notice_result', { p_id: job.id, p_attempt: job.attempts, p_provider: provider })
        .throwOnError();
      return !!provider;
    }),
  );
  return {
    claimed: jobs.length,
    submitted: sent.filter((r) => r.status === 'fulfilled' && r.value).length,
  };
}
