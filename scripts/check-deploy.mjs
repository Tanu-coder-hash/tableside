// Read settings without logging secrets or sending requests to the configured services.
import { existsSync } from 'node:fs';
if (existsSync('.env.local')) process.loadEnvFile('.env.local');
const env = process.env;
const live = process.argv.includes('--live');
const errors = [];
const has = (k) => !!env[k]?.trim();
function required(...names) {
  for (const k of names) if (!has(k)) errors.push('Missing ' + k);
}
function origin(k) {
  try {
    const u = new URL(env[k]);
    if (
      u.protocol === 'https:' &&
      u.origin === env[k].replace(/\/$/, '') &&
      !['localhost', '127.0.0.1'].includes(u.hostname)
    )
      return;
  } catch {}
  errors.push('Use a public HTTPS origin for ' + k);
}
origin('NEXT_PUBLIC_SUPABASE_URL');
origin('NEXT_PUBLIC_DINING_URL');
required('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'CRON_SECRET');
if ((env.CRON_SECRET || '').length < 32 || /\s/.test(env.CRON_SECRET || ''))
  errors.push('Use a long random CRON_SECRET without spaces');
if (has('MAILPIT_URL')) errors.push('Remove MAILPIT_URL from hosted settings');
const key = env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
if (key.startsWith('sb_secret_') || key === env.SUPABASE_SERVICE_ROLE_KEY)
  errors.push('Use only a public Supabase key in the browser');
if (key.startsWith('eyJ')) {
  try {
    if (JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role !== 'anon') throw Error();
  } catch {
    errors.push('Check the anon JWT role');
  }
}
const groups = [
  [
    'Razorpay',
    'NEXT_PUBLIC_RAZORPAY_KEY_ID',
    'RAZORPAY_KEY_SECRET',
    'RAZORPAY_WEBHOOK_SECRET',
    'RAZORPAY_RESTAURANT_ID',
  ],
  ['Email', 'RESEND_API_KEY', 'BILL_FROM'],
  [
    'WhatsApp',
    'WHATSAPP_TOKEN',
    'WHATSAPP_PHONE_ID',
    'WHATSAPP_TEMPLATE',
    'WHATSAPP_CONFIRMATION_TEMPLATE',
    'WHATSAPP_RECEIPT_TEMPLATE',
  ],
];
for (const [name, ...keys] of groups) {
  if (live || keys.some(has)) required(...keys);
  console.log(name, keys.every(has) ? 'settings present' : 'disabled or incomplete');
}
if (has('NEXT_PUBLIC_RAZORPAY_KEY_ID')) {
  if (!new RegExp(live ? '^rzp_live_' : '^rzp_(live|test)_').test(env.NEXT_PUBLIC_RAZORPAY_KEY_ID))
    errors.push('Check the Razorpay key mode');
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(env.RAZORPAY_RESTAURANT_ID || ''))
    errors.push('Check the Razorpay restaurant UUID');
  if (env.RAZORPAY_KEY_SECRET === env.RAZORPAY_WEBHOOK_SECRET)
    errors.push('Use a separate Razorpay webhook secret');
}
for (const k of Object.keys(env))
  if (
    /^NEXT_PUBLIC_.*(SECRET|SERVICE_ROLE|PRIVATE_KEY|WHATSAPP_TOKEN|RESEND_API_KEY)/.test(k) &&
    has(k)
  )
    errors.push('Remove private setting from the browser: ' + k);
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else
  console.log(
    'Configuration shape passed. Verify credentials, provider delivery, database and cron in staging.',
  );
