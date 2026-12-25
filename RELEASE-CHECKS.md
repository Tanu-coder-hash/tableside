# Release verification

| Check | Result |
|---|---|
| Clean dependency install from lockfile, ESLint, production build | Passed on Linux, Node 24 |
| All 10 SQL migrations in order, demo seed and venue provisioning | Passed on a disposable PostgreSQL database with a test Auth schema |
| tests/operations.sql, tests/restaurant.sql and tests/checkout.sql | Passed, including access boundaries, stock, settlement, expired orders and late capture review |
| Production server, separate guest and staff browser contexts, local Auth, PostgREST and Realtime | Passed |
| QR image, two guests at one table, extra order, guest privacy, kitchen and floor transitions, waiter call, combined payment and table closure | Passed |
| Mailpit confirmation, served bill and paid receipt | Passed |
| Razorpay checkout, dismissal, resume, capture and kitchen release | Passed with simulated checkout and gateway API |
| Invalid signature and two repeated valid webhook deliveries | Rejected invalid request. Accepted both retries with one payment record of ₹440 |
| WhatsApp confirmation, bill and receipt, Resend receipt | Passed against simulated provider endpoints |
| Public HTTPS deployment, real mobile payment apps, merchant settlement, recipient delivery and scheduled hosting jobs | Require staging and live checks in DEPLOY.md |

Test provider credentials, test servers, synthetic gateway responses and browser test infrastructure are excluded from the source release. The app uses real provider endpoints when enabled. No real funds were moved.
