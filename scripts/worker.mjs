// Run as a separate Node process, or schedule the same authenticated endpoint.
import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');
const secret = process.env.CRON_SECRET;
if (!secret) throw Error('Set CRON_SECRET on the worker and the Next.js server.');
const port = process.argv.slice(2).find((a) => /^\d+$/.test(a)) || process.env.PORT || 3000;
const origin = new URL(process.env.TABLESIDE_WORKER_ORIGIN || 'http://127.0.0.1:' + port);
if (
  origin.protocol !== 'https:' &&
  !(origin.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(origin.hostname))
)
  throw Error('Set TABLESIDE_WORKER_ORIGIN to the HTTPS app origin or local loopback.');
const endpoint = new URL('/api/bills', origin.origin);
const once = process.argv.includes('--once');
console.log('Processing TableSide deliveries on ' + origin.origin);
do {
  try {
    const r = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: { Authorization: 'Bearer ' + secret },
    });
    if (!r.ok) throw Error('HTTP ' + r.status);
    const { notices, results, checkoutErrors } = await r.json();
    if (checkoutErrors) console.error('Review pending online checkouts:', checkoutErrors);
    if (once || notices.claimed || results.length)
      console.log(
        new Date().toISOString(),
        'bills processed',
        results.length,
        'messages accepted',
        notices.submitted,
        'of',
        notices.claimed,
      );
  } catch {
    console.error(
      'Worker could not process deliveries. Check the server address, CRON_SECRET, database and migrations.',
    );
    if (once) process.exitCode = 1;
  }
  if (!once) await sleep(30000);
} while (!once);
