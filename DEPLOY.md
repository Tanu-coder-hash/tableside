# TableSide deployment

## Run the updated ZIP on Windows

Start Docker Desktop. Stop the old dev server and worker with Ctrl+C. Back up your database, keep the original folder, extract the ZIP to a new folder and open the inner tableside folder in VS Code. Use a current Node 22 LTS or Node 24. In PowerShell run each command separately and stop on errors.

```powershell
npm ci --legacy-peer-deps
npx supabase start
npx supabase migration up
npm run setup:local
npm run dev:phone
```

This project uses the same local Supabase project ID as TableSide Mobile. Apply both new migrations before taking orders. No database reset is needed. Setup creates a new demo manager in your local database. Save its credentials privately. Run setup once per new folder. For later starts run only the Supabase start and dev:phone commands.

In a second terminal in the same folder, keep the delivery worker running.

```powershell
npm run worker -- 3001
```

Open http://localhost:3001/admin/tables and sign in. Put your computer's current Wi-Fi IPv4 address in **Guest website address**, for example http://10.184.11.206:3001. Scan one of the updated codes on a phone on the same trusted Wi-Fi. Use /kitchen and /staff on the laptop. Only use this local server on a private network.

Without merchant keys the checkout shows waiter collection options. The generated local email setup captures messages in http://127.0.0.1:54324. Check the confirmation, itemised bill after serving and receipt after collection. A delivered email to your real inbox requires Resend. Never expose local Supabase or Mailpit to the internet.

## Stage a hosted venue

1. Create a separate Supabase project. Enable anonymous sign-in, configure Auth rate limits and ensure Realtime is enabled. Use a fresh backend per independent payment merchant. Keep local demo data out of hosted databases. Back up before upgrades.
2. In your project terminal connect to the intended staging project. Check the project reference and proposed SQL changes before applying them.

```powershell
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push --dry-run
npx supabase db push
```

3. Create confirmed manager, kitchen and waiter accounts under Supabase Authentication. Run the [onboarding SQL](docs/restaurant-architecture.md#onboard-a-restaurant) in the trusted SQL editor. Save the returned restaurant UUID for Razorpay. In production use separate staff accounts. Never run setup:local against hosted services.
4. Import the folder containing package.json into Vercel as a Next.js project. Use Node 24 and the included vercel.json. It installs dependencies and schedules /api/bills once a minute. Choose a plan supporting every-minute cron and commercial use. Vercel cron runs on production deployments. For a staging preview or alternative host use a supervised worker instead. If the host rejects the schedule, remove the crons entry and run the worker separately. Do not disable both.
5. Set hosting environment variables from .env.example. Use separate secrets for staging and production. Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY (publishable or anon), SUPABASE_SERVICE_ROLE_KEY (server secret), NEXT_PUBLIC_DINING_URL (canonical HTTPS origin only) and CRON_SECRET. Generate a long scheduler secret locally with the command below. Leave MAILPIT_URL unset. Never commit secrets or use a NEXT_PUBLIC prefix for private settings.

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

6. Configure the services below. In a shell with the intended hosted variables run **npm run check:deploy** for staging or **npm run check:deploy -- --live** to require all three providers and live Razorpay mode. The check reads the process environment and fills missing values from .env.local. Use a separate folder from the local demo. It validates settings only. Deploy or rebuild after setting variables.
7. Verify cron logs show successful authenticated requests with the same CRON_SECRET. For an external worker run **npm run worker** with TABLESIDE_WORKER_ORIGIN set to your HTTPS origin and CRON_SECRET supplied by your host. The worker only needs these two settings. For a one-time staging check append **-- --once**. Do not point a worker at a URL you do not control.
8. Set up the restaurant's menu, prices, quantities, kitchen stations, preparation times, allergens and alert destinations in /admin. Print fresh table codes from /admin/tables only after verifying your permanent HTTPS origin. Scan two different tables with a real phone over mobile data.

## Configure and verify the providers

- **Razorpay** — Use test credentials first. Set NEXT_PUBLIC_RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_RESTAURANT_ID and a separate RAZORPAY_WEBHOOK_SECRET. Enable automatic capture and subscribe to payment.captured at https://YOUR-DOMAIN/api/razorpay/webhook with the same webhook secret. Make sure the provider can reach this endpoint. The merchant account determines available methods. Verify actual UPI and card support on the intended devices.
- **Resend** — Verify the sending domain and set RESEND_API_KEY and BILL_FROM. Remove MAILPIT_URL. Confirm that the consented recipient receives the bill and receipt, including spam-folder checks. Review delivery logs for bounces.
- **WhatsApp Business** — Set WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_API_VERSION and WHATSAPP_LANGUAGE. Use approved templates for WHATSAPP_TEMPLATE, WHATSAPP_CONFIRMATION_TEMPLATE and WHATSAPP_RECEIPT_TEMPLATE. The guest option requires all three. Use WHATSAPP_FEEDBACK_TEMPLATE for optional follow-ups. Configure other alert templates if using WhatsApp for staff or reports. See [exact parameter lists](docs/restaurant-architecture.md#providers). Check delivery with an opted-in test number. Provider acceptance alone does not prove delivery.

## Acceptance and exception handling

- Verify **UPI / Card now** opens checkout. Dismiss it, confirm the kitchen has no ticket and resume from **My orders** in the original browser. Verify a captured payment releases exactly one ticket and the floor sees no remaining balance for it. Test a failed transaction, lost browser connection, repeated webhook and reconciliation in the merchant dashboard.
- A guest can initiate or resume a prepaid checkout for 15 minutes. The scheduled worker checks holds older than 20 minutes. Failed or empty attempts release reserved stock. Provider errors and uncertain payments stay pending for review. Check worker logs and merchant records before any additional collection. A served-ticket checkout stays bound until payment and must be resumed in the original browser. Escalate lost-device cases to the operator.
- The manager sees late captures in /admin. Never fulfil an expired ticket automatically. Reconcile with Razorpay and refund if needed. Once externally resolved, a trusted database operator can run the following with the exact payment ID from the alert.

```sql
update tableside_private.late_payments set resolved_at=now()
where payment_id='REPLACE_WITH_VERIFIED_PAYMENT_ID' and resolved_at is null;
```

- Test a second diner at the same table, an additional order, a waiter call, the served bill and combined settlement. Confirm each guest sees only their own tickets. Check the manager's totals, message failures, backups and restore procedure. Test rate limits and controls for copied QR codes before a public rollout.
- Start with one pilot venue. Repeat checks on live settings with an authorized small transaction before public sales. Refunds and disputes require merchant-side reconciliation. Bills show menu prices and are not GST tax invoices. Review compliance and pricing with each venue.
