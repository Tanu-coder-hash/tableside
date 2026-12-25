import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

// Query only the Supabase CLI's local instance. Never use inherited hosted keys.
const status = execFileSync(
  process.execPath,
  [
    'node_modules/supabase/dist/supabase.js',
    'status',
    '-o',
    'env',
    '--override-name',
    'api.url=API_URL',
    '--override-name',
    'auth.anon_key=ANON_KEY',
    '--override-name',
    'auth.service_role_key=SERVICE_ROLE_KEY',
  ],
  { encoding: 'utf8' },
);
const config = Object.fromEntries(
  [...status.matchAll(/^([A-Z_]+)=["']?([^"'\r\n]+)["']?\r?$/gm)].map(([, key, value]) => [
    key,
    value,
  ]),
);
const url = config.API_URL,
  anon = config.PUBLISHABLE_KEY || config.ANON_KEY;
const secret = config.SECRET_KEY || config.SERVICE_ROLE_KEY;
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url) || !anon || !secret) {
  throw new Error('Start the local Supabase stack and check npx supabase status.');
}
const envPath = '.env.local';
if (existsSync(envPath)) {
  const existing = readFileSync(envPath, 'utf8');
  if (!existing.includes(url) || !existing.includes(anon))
    throw new Error(
      'Existing .env.local left unchanged. Use a clean local copy or follow the hosted setup in README.md.',
    );
}
const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const restaurant_id = '10000000-0000-4000-8000-000000000001';
await db.from('restaurants').select('id').eq('id', restaurant_id).single().throwOnError();
await db.from('staff').select('user_id').limit(1).throwOnError();
const email = 'manager-' + randomBytes(5).toString('hex') + '@tableside.example';
const password = randomBytes(18).toString('base64url');
const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
if (error) throw error;
await db
  .from('staff')
  .insert({ user_id: data.user.id, restaurant_id, role: 'admin', display_name: 'Manager' })
  .throwOnError();
if (!existsSync(envPath))
  writeFileSync(
    envPath,
    'NEXT_PUBLIC_SUPABASE_URL=' + url + '\nNEXT_PUBLIC_SUPABASE_ANON_KEY=' + anon + '\n',
    { flag: 'wx', mode: 0o600 },
  );
const settings = readFileSync(envPath, 'utf8');
if (!/^SUPABASE_SERVICE_ROLE_KEY=/m.test(settings))
  appendFileSync(envPath, '\nSUPABASE_SERVICE_ROLE_KEY=' + secret + '\n');
if (!/^MAILPIT_URL=/m.test(settings))
  appendFileSync(envPath, 'MAILPIT_URL=http://127.0.0.1:54324\n');
if (!/^CRON_SECRET=/m.test(settings))
  appendFileSync(envPath, '\nCRON_SECRET=' + randomBytes(32).toString('hex') + '\n');
console.log('New LOCAL demo manager. Save these credentials privately.');
console.log('Email     ', email);
console.log('Password  ', password);
console.log('View test bills in your local inbox at http://127.0.0.1:54324');
console.log('Run npm run dev and sign in at /admin/tables. Scan a table code or click Open.');
