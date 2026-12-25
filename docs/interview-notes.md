# TableSide staff demo

## How do two cooks work on one order?

A kitchen user or manager accepts the whole ticket. Each station handles its own lines. The kitchen RPC locks the parent order before updating a line, so two cooks finishing at once cannot both miss the final transition. Only after the last active line is ready can a waiter mark the order served. Cancellation stops once cooking begins.

## What does Kitchen Pulse estimate?

It adds the remaining prep minutes of approved and cooking lines at a station, divides by parallel cooks, then adds the new dish's prep time. A station with 12 minutes of work and two cooks adds roughly 6 minutes to a 4-minute dish. When a line finishes, its saved prep estimate becomes 80% previous estimate plus 20% elapsed time. Durations below 30 seconds or above 180 minutes are ignored. This heuristic assumes similar batch sizes and station capacity. The cart uses the longest estimated wait and supports sorting by preparation time.

## How is access controlled?

Supabase Auth identifies the user. A staff row assigns one restaurant and role. Row Level Security filters reads and admin writes. Privileged operations check role, restaurant, session and allowed transitions inside PostgreSQL. Guests use anonymous accounts tied to active table memberships.

## What happens on a retry or network loss?

The server serializes table joins, checks a unique request ID and reads database prices. The client must reuse that ID for a retry to count as the same order. Kitchen timers use persisted timestamps. Realtime invalidates the displayed data and a periodic read handles missed events.

## What would you measure before a trial?

Compare estimated and actual cook times per station, approval delays, duplicate orders, missed calls and reconnect recovery. Reconcile the payment ledger against provider records. Test backups, privacy requirements, allergen details and an offline procedure before accepting real customers.
