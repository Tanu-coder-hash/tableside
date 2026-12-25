# TableSide

**Start with [DEPLOY.md](DEPLOY.md)** for local instructions, hosting and the go-live checklist.

A QR ordering app for dine-in restaurants. Next.js serves the guest, kitchen, waiter and admin screens. Supabase handles sign-in, database access and live changes. The included Indian menu uses rupees and sample food images. You can rename Cedar & Spice from **QR codes**.

See [the restaurant deployment guide](docs/restaurant-architecture.md) for the order lifecycle, tenant boundaries, setup for a paying restaurant, message templates and rollout checks.

## Upgrade from the previous ZIP

This is the same project with two additional SQL migrations. Finish any open demo visits first, then stop the old application. Keep the old folder and a database backup. Extract this ZIP into a separate folder. Run the setup below from the new folder. Use the same local Docker project. You do not need to reset the database.

TableSide Mobile QR codes still work at the same address. For upgrades from older releases, the migration replaces the nine predictable demo links with random links. Custom codes stay intact. Opening the home page no longer joins Table 01. Start at /admin/tables, sign in, then use **Open** on a table or scan its code. The base URL alone shows the scan instructions.

## Run in VS Code on Windows

1. Start Docker Desktop with Linux containers. Use an up-to-date Node.js 22 LTS or 24 and npm.
2. Stop your old Next.js terminal with Ctrl+C. Extract this ZIP to a new directory. Open the inner **tableside** folder containing package.json in VS Code. Keep the previous copy intact.
3. This project uses the same local Supabase project ID as the previous TableSide version. If that instance has data you need, back it up first. Run these commands in the VS Code terminal, one at a time.

```powershell
npm ci --legacy-peer-deps
npx supabase start
npx supabase migration up
npm run setup:local
npm run dev
```

The first startup downloads the local database services and seeds nine tables and sixteen menu items. If Supabase is already running, continue with the migration command. It applies pending local migrations and keeps your existing database. No reset is needed. On an existing unseeded local database, run supabase/seed.sql in the local Studio SQL editor after migrating.

**Sign in** with the new **Email** and **Password** printed by setup:local on separate lines. Copy each value without the label or surrounding spaces. The eye icon shows what you pasted. Each setup run creates another local manager. Keep the credentials private. The script writes local Supabase settings and a Mailpit address to .env.local and refuses a conflicting project.

Open the **Local** address printed by Next.js. If it says port 3001, use 3001 for all screens below. For the next run, start Docker Desktop and run `npx supabase start` and `npm run dev`. When finished, stop the terminals with Ctrl+C and run `npx supabase stop`.

With the app running, open a second VS Code terminal in this folder. Start the background worker with the app port that Next printed.

```powershell
npm run worker -- 3001
```

Use 3000 above if that is your port. Keep the worker running for automatic follow-ups and daily reports. Local setup generates its private CRON_SECRET. The worker checks every 30 seconds. Stop it with Ctrl+C. For a one-time check use `npm run worker -- 3001 --once`. No n8n or Google Sheets account is needed.

## Try a complete visit

Use the same manager for all staff screens in different tabs. Guest and staff sign-ins are separate. For different staff accounts use separate browser profiles.

| Page | What to try |
| --- | --- |
| /admin/tables | Name the restaurant, add tables and print or download their QR codes. |
| /admin | See paid sales, tips, orders, tables and recent feedback. Set alert addresses and edit dishes, portions or stations. |
| / | View the scan prompt. Scan using a phone camera or select a saved QR photo from the same site. |
| /t/[qrToken] | Each generated link identifies one table. In the menu, choose South Indian and Breakfast, sort by price, then add a dosa. |
| Cart | Enter a first name and any kitchen notes. Choose payment and bill delivery. To test email, use a sample address and opt in. Place the order. |
| /kitchen | Enable sound if desired. Accept the incoming ticket. Start cooking each dish and mark it ready. Filter by station for individual cooks. |
| My orders | Watch the ETA and dish status. Estimates depend on queue length, station capacity and past cooking times. |
| /staff | See the name, table and dishes. Deliver the food and mark the ticket served. That queues the bill for the selected channel. |
| View my bill | Check your own itemised bill, split estimate, tip calculator or print to PDF. Request a waiter or leave a review after service. |
| /staff | Resolve calls and select the occupied table. Check the balance. Confirm receipt of any remaining amount and close the visit. The table becomes free. |

The local email inbox is at **http://127.0.0.1:54324** on your computer. It captures test messages locally. The guest can also choose an on-screen bill. Each diner sees the orders from their own guest browser at the current table. Select **Order more** to place another order there. Only staff see the combined balance. Test isolation with two separate browser profiles, since tabs in the same profile share a sign-in. Staff identify the table, diner and unique order number. A guest using a fresh phone or cleared browser storage cannot recover a previous private order by scanning again.

## Scan with your phone

Use a private, trusted Wi-Fi network shared by the computer and phone. On /admin/tables enter the computer's Wi-Fi address and the app port under **Guest website address**, for example `http://192.168.1.15:3001`. Use the actual Wi-Fi IPv4 address from `ipconfig` if Next shows a virtual adapter. A phone treats localhost as the phone itself.

Try the address in the phone browser before printing. The phone only needs the app port. Next proxies the local database requests. Check network isolation and Windows firewall for your private network. Keep local Supabase away from public networks and the internet. Use a hosted HTTPS address and a hosted backend for a real restaurant. Set NEXT_PUBLIC_DINING_URL before building to make the deployed address the default for printed codes.

## Payments

- Cash, UPI later and Card later record how the guest intends to pay after service. A waiter verifies money received externally, selects the actual collection method and closes the remaining balance. Table tips are recorded at settlement. A split calculation does not create payments.
- **UPI / Card now** reserves stock, opens Razorpay and waits for verified capture before releasing the order to the kitchen. Resume from **My orders** in the same browser. See DEPLOY.md for expiry and reconciliation.
- For online checkout, configure NEXT_PUBLIC_RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_RESTAURANT_ID (the receiving venue UUID), SUPABASE_SERVICE_ROLE_KEY and RAZORPAY_WEBHOOK_SECRET. Start with test mode and automatic capture. Subscribe to payment.captured at `https://YOUR-DOMAIN/api/razorpay/webhook`. Rebuild after changing public settings.
- After service the original ordering browser can pay one whole order from **View bill**. The server checks the signature, provider order, captured status, INR amount and database record. A pending checkout blocks manual collection to avoid double payment. Resume it in that same browser. If the device is lost or capture is uncertain, reconcile with Razorpay and the database before accepting another payment.

## Email and WhatsApp

A served order triggers its itemised bill. The payment receipt follows confirmed collection. For unattended delivery and 11 pm reports run the worker above or schedule an HTTPS request to /api/bills every minute using an Authorization header containing `Bearer YOUR_CRON_SECRET`. Set CRON_SECRET on the server. Retries have a five-attempt limit. Submitted means accepted by the provider. It does not confirm delivery to the recipient.

- **Local email** uses MAILPIT_URL, set automatically by setup:local. Leave this empty on hosted servers.
- **Real email** requires RESEND_API_KEY and BILL_FROM with a verified sender. Set SUPABASE_SERVICE_ROLE_KEY for delivery.
- **WhatsApp** requires SUPABASE_SERVICE_ROLE_KEY, WHATSAPP_TOKEN, WHATSAPP_PHONE_ID (Meta phone number ID) and the three approved templates WHATSAPP_TEMPLATE, WHATSAPP_CONFIRMATION_TEMPLATE and WHATSAPP_RECEIPT_TEMPLATE. Use an approved utility template with five positional text fields in this order — restaurant name, short order reference, table label, itemised dish text, total. Match WHATSAPP_LANGUAGE and WHATSAPP_API_VERSION to the Meta account. Configure the other event templates in [the deployment guide](docs/restaurant-architecture.md). Test with an opted-in recipient and check the template length for large orders.
- Email and phone destinations are kept out of the menu, waiter and kitchen streams. Each queued delivery clears its contact when the provider accepts it. A scheduled receipt or follow-up keeps its own destination until processed. Run the worker for expiry cleanup. Review retention for failures, backups and provider logs before launch.

## Hosted database and staff

Use the server settings listed in .env.example. Never commit .env.local or expose server keys through NEXT_PUBLIC variables. Apply the SQL migrations in filename order, or use the normal Supabase migration process for pending files. Back up existing data first. Enable anonymous guest sign-in and check the supabase_realtime publication. Use separate test and production projects. Keep seed data local.

Follow [restaurant onboarding](docs/restaurant-architecture.md#onboard-a-restaurant) to create the location and staff roles. Confirm actual recipes, allergens, currency, local tax and invoicing requirements. The included bills use menu prices and do not calculate separate GST.

## Checks and backups

- Run `npm run lint`, `npm run build` and `npm start`. Rebuild after changing browser environment variables.
- Run tests/operations.sql, tests/restaurant.sql and tests/checkout.sql as postgres on a seeded test database. Each file rolls back its fixtures. They check stock recovery, report deduplication, private guest orders, feedback access, access isolation, duplicate orders, station timing, delivery claims, incorrect payment amounts, repeated capture and settlement.
- Reconnect a kitchen browser after an order arrives and check that the order appears once. Realtime changes trigger refreshes with periodic reads as a fallback. Sound alerts need an open staff page and user interaction.
- With PostgreSQL 17 client tools on a development instance, run `pgbench -h 127.0.0.1 -p 54322 -U postgres -n -c 8 -j 2 -t 25 -f tests/load.sql postgres` for a read test.
- `npm run export:local` creates a private PostgreSQL dump of public and tableside_private in backups. It excludes Auth and Storage. Use a full provider backup for recovery and test restoration on a separate instance.
- Optional monitoring uses NEXT_PUBLIC_SENTRY_DSN and SENTRY_DSN. Review data scrubbing before using real guest information. See docs/interview-notes.md for implementation notes.
