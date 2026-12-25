# TableSide restaurant deployment guide

TableSide serves several restaurants from one Next.js application and Supabase project. A restaurant represents one venue. The default operating assumptions are Indian rupees, kitchen preparation estimates in minutes, and reporting in India Standard Time. In this version a staff login belongs to one venue. The payment provider account is bound to one venue per deployment.

## How a visit works

```mermaid
flowchart TD
  A[QR on the table] --> B[Next.js guest menu]
  B --> C[Supabase anonymous sign-in]
  C --> D[Resolve table token and join open visit]
  D --> E[Submit cart and expected total]
  E --> F[Postgres transaction]
  F --> G[Order, prices and stock reservation]
  G --> H[Kitchen accepts and prepares dishes]
  H --> I[Waiter serves the complete order]
  I --> J[Itemised bill]
  I --> K[Razorpay capture or staff settlement]
  K --> L[Paid receipt and optional feedback request]
  F --> M[Confirmation with ETA]
  D --> N[Waiter request]
  J --> O[Delivery worker]
  L --> O
  M --> O
  N --> O
  O --> P[Email or WhatsApp]
  G --> Q[Private guest tracker via Realtime]
  K --> R[Owner sales dashboard]
```

| Restaurant workflow | TableSide implementation |
| --- | --- |
| Guest entry | The root page shows scan instructions. A random QR URL identifies the table. The server resolves the venue and open session, so the client never assigns itself a table number. |
| Order | The database checks membership, price, availability and stock, locks dish rows consistently, and persists one order per request ID. Replaying an identical submission creates no second ticket. |
| Kitchen | A ticket number connects kitchen stations, waiter, guest and delivered copy. A cook starts and finishes individual dishes. The whole order becomes ready after the last dish. |
| Call waiter | The floor sees the table and request. An optional alert goes to a configured staff contact. Repeated identical open calls are combined. |
| Bill and payment | Each guest sees their own order lines. The waiter sees the full settlement at the table. Pay-later choices are externally collected. Prepaid tickets await verified Razorpay capture before kitchen acceptance. A verified online payment offsets the waiter balance. |
| Receipt | Serving issues the itemised bill. A paid receipt follows a confirmed capture or collection. A separate opt-in enables a feedback link scheduled 20 minutes later. |
| Feedback | One review is accepted per ordering browser per visit. A private single-use link remains available for seven days after payment. A score of 1–3 also generates an owner alert. The Google review link is offered for all scores. |
| Inventory | A blank portion count means unlimited. Setting zero or switching to Sold out hides a dish. Tracked portions are reserved when ordered and restored on cancellation before cooking. |
| Owner reporting | The admin dashboard shows open tables, placed orders excluding cancellations, confirmed sales net of tips, tips, low stock, recent feedback and delivery failures. An 11 pm IST snapshot can go to the owner. |

## Access and privacy

- The Supabase database enforces restaurant, role, session membership and order ownership. Guest read rules apply to order rows and related dish rows. Guests may share the same table session without sharing their private bill. The kitchen and floor see service details for their own venue.
- A browser profile is one guest identity. Names help the waiter serve the right seat. Names do not authenticate customers. Two diners using one browser share that profile. A different phone or cleared storage cannot recover the original order through the QR alone.
- A static QR is a link and can be copied. **Replace code** on an unoccupied table invalidates the old URL. Print the replacement. For a venue that requires physical presence, add a staff-opened seating or short-lived table PIN before public rollout. Consider abuse protection and rate limits for anonymous sign-in, order requests and outbound messaging.
- Authentication for owners is a staff login. Only an admin can view the owner summary or change contacts. The delivery worker uses a separate server secret. Do not expose service keys, customer destinations, QR tokens or feedback links in logs. Review error monitoring and link retention.
- Realtime and periodic reads update live screens. A browser must be open to hear its sound alerts. The server checks status transitions again at write time. If connectivity fails during checkout, resume from the original device and verify the recorded result before collecting money again.

## Onboard a restaurant

1. Create a hosted Supabase project for staging. Enable anonymous sign-ins, use the project's Auth protections and confirm the supabase_realtime publication is active. Back up any existing tenant data. Apply pending SQL files in filename order using the Supabase migration process. Leave local seed data out of hosted projects.
2. Create a confirmed user for the manager in Supabase Auth. Use the trusted SQL editor to run the following once. Substitute the Auth UUID and desired table count. The function creates the restaurant, manager role and random table codes together and returns the restaurant UUID.

```sql
select public.provision_restaurant('My Restaurant', 'MANAGER_AUTH_UUID'::uuid, 15);
```

3. Create separate confirmed Auth users for the team and assign roles. Use each returned Auth UUID once.

```sql
insert into public.staff(user_id,restaurant_id,display_name,role)
values ('COOK_AUTH_UUID','RESTAURANT_UUID','Chef','kitchen'),
       ('SERVER_AUTH_UUID','RESTAURANT_UUID','Server','waiter');
```

4. Deploy the full Next.js server, including API routes, with Node.js 22 LTS or 24. Use `npm ci --legacy-peer-deps`, `npm run build` and `npm start`. Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, NEXT_PUBLIC_DINING_URL (the HTTPS site origin), SUPABASE_SERVICE_ROLE_KEY and CRON_SECRET. Use hosting secrets for private keys and a long random worker secret. Rebuild after changing public settings. Leave MAILPIT_URL empty in production.
5. In /admin set up stations, dishes, prices, portion counts, prep times, dietary tags and allergens. The supplied photo library is a sample. Check every menu entry with the venue. Configure verified staff and owner contacts in **Alerts and daily report**. Use a full international number such as +91 followed by the mobile number, or an email address. Leave a contact empty to disable that audience.
6. From /admin/tables check the venue name and public origin. Scan codes for at least two different tables. Match the displayed table labels with physical seats before printing all codes. A staff member can use **Open** to simulate a scan during setup.
7. Run the pilot checks below before enabling paid traffic.

## Messaging and scheduling

Run `npm run worker` as a supervised process alongside the server, or call the HTTPS /api/bills route every minute with the Authorization header `Bearer YOUR_CRON_SECRET`. A remote worker uses TABLESIDE_WORKER_ORIGIN pointing to the trusted Next.js origin. For a same-machine local demo use `npm run worker -- 3001` with the actual port. Do not use an untrusted endpoint. The scheduler also processes account-wide expiry cleanup and the daily report. An open staff screen can accelerate venue-specific delivery.

The worker uses PostgreSQL jobs with unique event keys and two-minute leases. Notice failures retry with backoff up to five attempts. An interrupted worker can reacquire a lease. Resend receives an idempotency key. A provider accepting a message before the worker records its response can still lead to a duplicate on retry, particularly on WhatsApp. Submitted means accepted by the provider. Check provider logs for actual delivery.

Delivery jobs clear their destination on acceptance, cancellation or final failure. Scheduled jobs retain their own destination until processed. The scheduled worker clears stale delivery destinations after 48 hours and prunes processed notice records after 30 days. The venue's saved contacts, feedback and transaction history remain until managed separately. Establish retention, deletion, consent and backup procedures before real use.

The report runs once per venue on the first scheduled check from 23:00 to 23:59 IST. It includes payments captured since midnight, excludes tips from sales and counts non-cancelled orders placed that day. Later payments are outside that snapshot. A missed job window needs manual reconciliation. Use this summary for service operations and keep a separate statutory ledger.

### Providers

For email use a verified Resend sender with BILL_FROM and RESEND_API_KEY. During local testing Mailpit takes precedence and captures messages at http://127.0.0.1:54324.

For WhatsApp set WHATSAPP_PHONE_ID, WHATSAPP_TOKEN, WHATSAPP_API_VERSION and WHATSAPP_LANGUAGE. Supply the names of approved templates below. Match each body parameter in the listed order. Check eligibility, length limits and opt-in with Meta before enabling the channel.

| Environment variable | Body parameters in order |
| --- | --- |
| WHATSAPP_TEMPLATE | Restaurant, order number, table, item lines, total |
| WHATSAPP_CONFIRMATION_TEMPLATE | Restaurant, order number, table, estimated minutes |
| WHATSAPP_RECEIPT_TEMPLATE | Restaurant, order number, table, paid food total |
| WHATSAPP_FEEDBACK_TEMPLATE | Restaurant, single-use feedback URL |
| WHATSAPP_ASSISTANCE_TEMPLATE | Restaurant, table, reason |
| WHATSAPP_CONCERN_TEMPLATE | Restaurant, table, rating, comment |
| WHATSAPP_REPORT_TEMPLATE | Restaurant, date, order count, net sales, tips |

Set up all templates before enabling WhatsApp. Missing templates prevent those notifications from being sent. The deployment shares the email sender and messaging number. Restaurants that need independent sender identities should have separate deployments or a provider configuration designed for multiple tenants.

### Payments

See [checkout, expiry and refund review](../DEPLOY.md) for release instructions. Use Razorpay test credentials first. Supply NEXT_PUBLIC_RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET and RAZORPAY_RESTAURANT_ID. Use the actual receiving merchant's venue UUID. Configure automatic capture and the signed payment.captured webhook for /api/razorpay/webhook. The server validates payment identity, captured status, currency and price, and ignores a repeated confirmation for the same payment. A pending checkout prevents a second collection. A customer who dismisses checkout must resume it from the same browser. Establish a support procedure for lost devices or stuck payments.

Other venues use waiter-confirmed payments. To settle into different merchant accounts, use isolated deployments and backends per merchant or implement a verified multi-merchant arrangement before launch. Do not route separate restaurants' payments through an unrelated account. The split tool calculates shares. Partial online charges, refunds, chargeback reconciliation, automated payouts and tax invoice generation are outside this release.

## Pilot checks

- Run `npm run lint` and `npm run build`. In a disposable migrated database with the local seed, execute tests/operations.sql and tests/restaurant.sql as postgres. Both roll back their fixtures.
- Place orders from two browser profiles on one QR and another table. Check that only the correct venue's staff receive them and that each browser can read only its own orders. Test retries while reconnecting.
- Set one portion left. Try ordering it at two tables. Cancel the successful ticket before cooking and check that the portion returns.
- Test a failed delivery, a repeated payment webhook, an unpaid order and an opt-in feedback request after closing a table. Reconcile net sales and tips against actual payment records.
- Verify production DNS, HTTPS, Auth settings, database backups and restore, provider accounts, alerting, customer support and a manual fallback for a network outage. Validate GST, invoicing and privacy obligations with the restaurant before going live.
