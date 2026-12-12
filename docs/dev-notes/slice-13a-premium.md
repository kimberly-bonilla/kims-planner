# Slice 13a: Premium subscriptions with Stripe (development notes)

**PRD requirements:**
- **PRM-1:** an upgrade prompt wherever a Premium feature is offered to a free user.
- **PRM-2:** monthly and yearly Premium plans with a 3-day free trial.
- **INT-1…INT-4:** Stripe Checkout, the Customer Portal, webhooks that keep the subscription in sync, and Premium status the whole app can check.
- **EVT-1:** free users get one event; Premium users get unlimited events and an event switcher.
- **TEC-3:** payments handled by Stripe; card details never touch our servers.

**Founder decisions for this slice:**
- **Prices:** $9.99/month or $99/year, **the same numbers in USD and CAD** (changed from the PRD's $8.99/$89 USD on Dec 11, 2026).
- **No Stripe account yet:** build it with Stripe mocked in tests, plus a setup guide (`docs/stripe-setup.md`). Until the keys are added, the site says "Premium is coming soon".
- **Split Slice 13 in two:** 13a is subscriptions, the trial, unlimited events and the switcher. 13b is read-only extra events after Premium ends (`is_event_editable` in RLS on every event table).

**Shipped across two PRs:**
- **PR #35** (`61a90ec`, merged as `3e1a37f`): the slice. CI passed on the PR and on `main`, **60 of 60** browser tests each time. The Vercel production deploy completed.
- **PR #36** (`60e991b`, merged as `89b8b49`): "New event" links, a gap the founder found while following the setup guide (see Bugs). CI passed on the PR and on `main`, **60 of 60** each, and Vercel deployed it.

**Live:** https://kims-planner-kimberlyb.vercel.app. The migration `20261210172335_premium.sql` was applied to the live database before the code was merged. Checked:
- RLS on both new tables.
- `authenticated` can only read `subscriptions`; `webhook_events` is for `service_role` only.
- The four webhook functions are executable by `service_role` only. `is_premium`, `max_events_for` and `check_active_event_owner` are executable by no client role.
- `authenticated` can update only `profiles.active_event_id`.

After the founder added the Stripe keys, a real test-mode checkout created a **CAD monthly trial** (ending Dec 15). Both webhook deliveries (`customer.subscription.created`, `checkout.session.completed`) were processed with no errors.

---

## 1. Problem it solves

Until now every user was on the free plan with one event, and there was no way to pay. Slice 13a adds the business model:

- **A public pricing page** (`/pricing`) with Monthly/Yearly and CAD/USD toggles, a Free card and a Premium card. The Yearly toggle reads "Yearly (save 17%)". Features that aren't built yet say "(coming soon)".
- **A 3-day free trial** through Stripe Checkout, offered once per person. Someone who has already had a trial sees "Subscribe to Premium" instead.
- **Plan & billing** (`/app/settings/billing`): the current plan ("Free", "Premium free trial", "Premium", "Premium (cancelled)", or a payment problem), the price, and **Manage billing**, which opens Stripe's Customer Portal to change plan, update the card or cancel.
- **Unlimited events for Premium.** Free users who try to create a second event see an upgrade prompt.
- **An event switcher** above every page when you have more than one event. It remembers the event you picked.
- **A Premium badge** in the account menu, and "Plan & billing" and "New event" links.

## 2. User problem or business need

- **User:** "I'm planning my wedding *and* my sister's shower, so I need more than one event." And: "I want to try it before I pay."
- **Business:** this is the revenue. The free plan is useful on its own, and Premium adds unlimited events now, with AI vendor outreach, the reply hub, comparison and the planning assistant in later slices. Getting billing, Premium status and the upgrade prompt right now means every later Premium feature only has to call `requirePremium` and show `UpgradePrompt`.

## 3. Database tables involved and why they exist

### `subscriptions` (new table)
One row per user: the app's copy of their Stripe subscription, written only by the webhook.

| Column | Why |
|---|---|
| `user_id` (PK) | One subscription per person; deleting the account deletes it. |
| `source` | `stripe` now, `revenuecat` for the mobile apps (Slice 24). |
| `stripe_customer_id`, `stripe_subscription_id` | Unique; link the row to Stripe. |
| `revenuecat_app_user_id` | For Slice 24. |
| `status` | Stripe's status: `none`, `incomplete`, `incomplete_expired`, `trialing`, `active`, `past_due`, `canceled`, `unpaid`, `paused`. |
| `price_interval`, `currency` | Month or year, CAD or USD, for showing the price. |
| `trial_end`, `current_period_end` | When the trial or paid period ends. |
| `cancel_at_period_end` | "Cancelled, but Premium until…". |
| `has_used_trial` | Set once any trial starts, so a person gets only one. |
| `created_at`, `updated_at` | `updated_at` is kept by a trigger. |

- **RLS:** users can read their own row. All client writes are revoked; only `service_role` (the webhook) writes.

### `webhook_events` (new table)
Every Stripe delivery: `id` (Stripe's event id), `source`, `type`, `received_at`, `processed_at`, `error`. It makes webhooks **idempotent** (the same event is never applied twice) and makes failures **visible** (the error is stored; NFR-7). Only `service_role` can read or write it.

### `profiles.active_event_id` (new column)
The event the user picked last. A trigger (`profiles_check_active_event`) refuses an event the user doesn't own (`active_event_not_owned`), and deleting the event sets it to `null`. In Slice 13b this becomes "the event that stays editable after Premium ends".

### Functions
| Function | Purpose |
|---|---|
| `is_premium(user)` | `trialing`, `active` or `past_due`, and the period hasn't ended more than 3 days ago (a grace period for late webhooks and card retries). |
| `max_events_for(user)` | 1000 for Premium, otherwise 1. Used by the `events` insert trigger (from Slice 2), so the limit holds even for direct Supabase writes (the mobile app). |
| `set_stripe_customer(user, customer)` | Saves the Stripe customer before checkout. |
| `apply_stripe_subscription(...)` | Upserts the row from a webhook. It won't let an event about an old, dead subscription overwrite a newer live one. |
| `begin_webhook_event(id, source, type)` | Returns `true` if this delivery should be processed: the first time, or a retry after an error or a stalled delivery (more than 5 minutes). Returns `false` for a duplicate or one in progress. |
| `finish_webhook_event(id, error)` | Marks it processed, or records the error. |

All are `security definer` with an empty `search_path`. The webhook functions are executable by `service_role` only.

## 4. API endpoints involved and their purpose

**API Route**
| Route | Purpose |
|---|---|
| `POST /api/webhooks/stripe` | Verifies Stripe's signature, then handles `checkout.session.completed`, `customer.subscription.created/updated/deleted` and `invoice.payment_failed`. It always fetches the subscription fresh from Stripe and saves it. Returns 503 "Billing is not set up" until the keys exist, 400 for a bad signature, and 500 (with the error recorded) so Stripe retries. Other event types are ignored. |

**Server Actions**
| Action | Purpose |
|---|---|
| `startCheckout(formData)` | Validates interval and currency. Creates the Stripe customer once (idempotency key `customer-{user id}`) and saves it. Opens a subscription Checkout session with the right price, `metadata.user_id`, and `trial_period_days: 3` unless the trial has been used. |
| `openCustomerPortal()` | Opens Stripe's Customer Portal and returns to Plan & billing. |
| `setActiveEvent(formData)` | Saves the picked event and opens it. |
| `createEvent` (changed) | Uses the Premium limit, and makes the new event the active one. |

**Reads:** `getMySubscription()` (the user's own row through RLS, cached per request) and `getIsPremium()`.

## 5. Files created or modified and why they are important

### Database
- `20261210172335_premium.sql`: both tables, `active_event_id`, its trigger, and the six functions.

### Shared logic (`packages/core/src/premium.ts`)
- `PLAN_PRICES` (cents), `formatPlanPrice` ("US$9.99", "CA$99"), `yearlySavingsPercent`.
- `isPremium(subscription, now)`: the same rule as the database, grace period included.
- `eventLimitFor`, `summarizePlan` (free / trial / premium / canceling / past_due).
- `subscriptionUpdateFromStripe`: turns a Stripe subscription into the row to save. It reads the period end from the subscription item (where this Stripe API version keeps it), treats `cancel_at` as a scheduled cancellation, maps unknown statuses to `incomplete`, and takes the user from `metadata.user_id`.

### Web app
- `lib/billing/stripe.ts`: `stripeSettings()` returns nothing unless the secret key, service-role key and all four price ids are set. That's how the site knows to say "coming soon".
- `lib/billing/stripe-webhook.ts`: the webhook logic, with its database and Stripe calls passed in, so it can be tested without either.
- `lib/billing/premium.ts`, `lib/supabase/admin.ts` (the server-only service-role client), `lib/site-origin.ts`.
- `app/api/webhooks/stripe/route.ts`, `app/pricing/page.tsx`, `app/(app)/app/settings/billing/page.tsx` and `actions.ts`.
- `components/premium/premium-badge.tsx`, `components/premium/upgrade-prompt.tsx`, `components/events/event-switcher.tsx`.
- Changed: the app layout (switcher, Premium status), the side and bottom navigation (they follow the event in the URL), the account menu, the "new event" page, `/app` (opens the current event) and the landing page (pricing link).
- `docs/stripe-setup.md`: the founder's step-by-step guide.

### Tests
- `packages/core/src/premium.test.ts`, `tests/stripe-webhook.test.ts`, `tests/nav-items.test.ts`, `tests/integration/subscriptions-rls.int.test.ts`, `e2e/premium.spec.ts`, and an updated `e2e/events.spec.ts`.

## 6. Authentication flow step by step

**Starting a trial**
1. A signed-out visitor on `/pricing` clicks "Start your 3-day free trial" and is sent to log in, then back to the same plan.
2. Signed in, the form posts to `startCheckout`, which calls `requireUser()`.
3. The user id goes into Stripe as `metadata.user_id` on the subscription. The browser never sends a user id.
4. The user pays on Stripe's page; card details never reach our server.

**The webhook (no user session)**
1. Stripe calls the route; it verifies the signature with the webhook secret. A forged request gets 400 and touches nothing.
2. `begin_webhook_event` decides whether to process it.
3. The route fetches the subscription from Stripe and saves it with the service-role client through `apply_stripe_subscription`.

**Every signed-in page**
1. The layout reads the user's own `subscriptions` row (RLS) to show the badge and switcher.
2. Creating an event checks the limit in the action, and again in the database insert trigger (`max_events_for`).

## 7. How the feature works from the user's perspective

1. **Landing page → "See Premium and pricing".** Pick "Yearly (save 17%)" and CAD: "CA$99 / year".
2. **"Start your 3-day free trial"** goes to Stripe Checkout. Pay with a test card.
3. **Back on Plan & billing:** "Welcome to Premium! You can now create another event", with "Premium free trial" and "Your trial ends on…".
4. **New event** (account menu, or the link above each page) creates a second event, and the **event switcher** appears.
5. **Pick an event** in the switcher; `/app` remembers it next time.
6. **Manage billing → cancel:** "Premium (cancelled)… You keep Premium until…". Both events stay, but a third is refused with the upgrade prompt.
7. **A free user** creating a second event sees "Plan more than one event" with "Try Premium free for 3 days".

## 8. How the feature works technically

- **Stripe is the source of truth; the database is a copy.** The webhook always fetches the current subscription from Stripe instead of trusting the event body. Out-of-order or repeated events then just save the latest state.
- **Idempotency in one SQL call:** `begin_webhook_event` inserts the event id or inspects the existing row, so two deliveries at once can't both process.
- **Premium is computed, not stored:** status plus period end, with a 3-day grace. The same rule exists in TypeScript (`isPremium`) and SQL (`is_premium`), each tested.
- **Feature flag by configuration:** without all the Stripe variables, `stripeSettings()` is `null`, the pricing page shows "Premium is coming soon" and the webhook returns 503. No code change is needed to turn billing on.
- **The current event comes from the URL:** the navigation and switcher read the event id from the path, falling back to `active_event_id`, so links always match the page you're on.
- **Switching without JavaScript:** the switcher is a form; JavaScript submits it on change, and a `<noscript>` button covers the rest.

## 9. Security considerations implemented

- **Signature verification** on every webhook (`constructEventAsync` with the webhook secret).
- **No client writes** to `subscriptions` or `webhook_events`; only the service role, from the server.
- **The service-role key is server-only** (`server-only` import, no `NEXT_PUBLIC_` prefix), and none of the Stripe secrets reach the browser.
- **The user id comes from the session,** never the form, and is stored in Stripe metadata by the server.
- **The event limit is enforced in the database** (an insert trigger), not just hidden in the UI, so the mobile app can't bypass it.
- **`active_event_id` can only point to your own event** (trigger), and only that column is writable.
- **One trial per person** (`has_used_trial`), checked on the server when the Checkout session is created.
- **Stale webhooks can't downgrade a live subscription.**
- **Definer functions with an empty `search_path`,** executable only by the roles that need them.

## 10. Tests added

**Unit tests, core (`premium.test.ts`): 11 new (core now 201)**
- Prices: formatting ("US$9.99", "CA$99"), yearly savings, interval parsing.
- `isPremium`: trialing, active, past_due, canceled, the 3-day grace and just past it, no period end.
- `summarizePlan` for each plan.
- `subscriptionUpdateFromStripe`: period end on the item or the subscription, `cancel_at`, unknown statuses, missing user.

**Unit tests, web: 10 new (web now 21)**
- `stripe-webhook.test.ts` (8), using Stripe's real signature code with fake keys:
  - a missing or forged signature is refused without touching the database;
  - an update is applied once, and a repeat is a duplicate;
  - a failure is recorded with a 500;
  - unhandled types are ignored;
  - checkout uses the session's subscription and user;
  - a one-off checkout is ignored;
  - a payment failure finds the subscription on both invoice shapes;
  - the user is found through the saved customer.
- `nav-items.test.ts` (2): the current event comes from the URL, with the right fallbacks.

**Database integration tests (`subscriptions-rls.int.test.ts`, local Supabase): 7**
1. Free users get one event.
2. Users can't write their subscription or call the webhook functions.
3. A trial grants unlimited events.
4. After cancelling, existing events stay but new ones are refused.
5. A late event about an old subscription doesn't overwrite a newer one.
6. Webhook deliveries are processed once, and retried after an error.
7. The active event must be the user's own.

**Browser tests (`premium.spec.ts`), desktop and phone**
- Pricing: the toggles switch between US$9.99, US$99, CA$99 and CA$9.99; "coming soon" without Stripe; axe check.
- Account flow:
  - a free user sees the upgrade prompt;
  - a trial (granted through the service-role function) shows "CA$9.99 / month" and the trial end;
  - the "New event" link (PR #36) works;
  - a second event and the switcher work;
  - `/app` remembers the choice;
  - after cancelling, both events stay and a third is refused.
- `events.spec.ts`: the free limit now expects the upgrade prompt.

**Local checks:**
- **PGlite:** all migrations applied, then checks of the limit, refused client access, trials, grace periods, stale events, idempotency and retries, active event ownership, and cascades.
- **Axe and screenshots** of pricing, landing and a temporary Premium preview page (deleted afterwards).
- Lint, type check, clean builds, and the local browser tests (12 passed; the account tests only run in CI).

## 11. Bugs encountered

1. **Prices showed 100 times too small:** I passed dollars to `formatMoney`, which already takes cents.
2. **A wrong expected time in a test:** I worked out a Unix timestamp by hand and got 05:33:20Z instead of 04:53:20Z.
3. **Vitest couldn't resolve `@/` imports** in the new web unit tests.
4. **A strict TypeScript error** reading a regex match group in `currentEventId`.
5. **A tangled type cast** in the webhook route.
6. **Stripe's new API shape:** in `2026-11-18`, `current_period_end` moved to subscription items, and invoices keep the subscription under `parent.subscription_details`.
7. **Tooling:** the hidden browser pane returned empty screenshots, AxeBuilder needed a browser context, escaping broke a PGlite script, and a combined SQL query against the live database returned only partial results.
8. **Missing "New event" link (found by the founder):** after paying, there was no way to reach the create-event page, because the only button was on the empty dashboard. The browser test went straight to the address, so it never noticed.
9. **PRs merged before CI finished,** again (#35 and #36).

## 12. How the bugs were fixed

1. Passed cents, and added price formatting tests.
2. Corrected the expected value. Lesson: compute expected timestamps with code.
3. Added the `@` alias to `vitest.config.ts`.
4. `const id = match?.[1]`, with a check.
5. Simplified it to `as unknown as StripeSubscriptionLike` with a comment.
6. `subscriptionUpdateFromStripe` reads the item first, then the subscription. The webhook reads both invoice shapes, and both are tested.
7. Used Playwright screenshots, `browser.newContext()` for axe, fixed the script with `sed`, and ran the live checks one query at a time.
8. **PR #36:** "New event" in the account menu for everyone, a "New event" link beside the switcher for Premium users (even with one event), and a link in the post-checkout welcome. The browser test now clicks the link instead of typing the address.
9. **No code change.** Branch protection on `main` would stop merges before CI passes.

## 13. Key technical decisions and why they were chosen

- **Stripe Checkout and the Customer Portal,** not our own payment forms: no card data on our servers, and Stripe handles tax, 3-D Secure, receipts, card updates and cancellation.
- **Always re-fetch the subscription in the webhook:** ordering and duplicates stop mattering.
- **A `webhook_events` table** instead of only in-memory checks: idempotency across servers, safe retries, and failures you can see.
- **Premium computed from status and dates,** with a 3-day grace period, so a late webhook doesn't lock a paying user out.
- **The limit in the database** (`max_events_for` in the `events` insert trigger, with a lock so two requests at once can't both pass), because the mobile app will write straight to Supabase.
- **One `subscriptions` row with a `source` column,** so App Store and Google Play subscriptions (RevenueCat, Slice 24) share the same Premium check.
- **Built before the Stripe account existed,** behind a configuration check: the founder could ship the pricing page and set up Stripe later, without a code change.
- **Same price numbers in CAD and USD** (founder's choice): simple to explain, with separate Stripe prices so either can change later.
- **Splitting the slice:** 13a delivers payments and unlimited events. 13b is the riskier read-only RLS change on every event table, done on its own.
- **The current event comes from the URL:** links never disagree with the page, and `active_event_id` only matters outside an event.

## 14. What I learned from this slice

- **Webhooks arrive late, twice, or out of order.** Treat each one as "go and look", not "apply this change".
- **Stripe's API changes shape between versions:** pin the version, and test against the real shapes.
- **Test the path a user takes, not only the address:** going straight to `/app/events/new` passed while the link a user needed didn't exist.
- **Keep secrets out of the build until they exist:** a configuration check turns billing on, with no special code paths.
- **The same rule in two languages needs two sets of tests:** `isPremium` in TypeScript and `is_premium` in SQL.
- **Following your own setup guide end to end** finds gaps that tests don't.

## 15. Resume talking points

- Built Premium subscriptions for a Next.js and Supabase SaaS with Stripe Checkout, the Customer Portal and a 3-day trial (once per customer), with USD and CAD prices and monthly or yearly billing.
- Designed an idempotent, signature-verified Stripe webhook with retry-safe processing, failure logging and protection against out-of-order events, backed by PostgreSQL `security definer` functions callable only by the service role.
- Enforced plan limits in the database so no client can bypass them, and covered the slice with 21 unit tests, 7 RLS integration tests and an end-to-end subscription flow; CI passed 60 of 60 browser tests.

## 16. Interview talking points

**"How do you know if a user is Premium?"**
The webhook keeps a copy of their Stripe subscription in `subscriptions`. Premium means the status is trialing, active or past due, and the paid period hasn't ended more than 3 days ago. That rule exists as `isPremium` in TypeScript for the UI, and `is_premium` in SQL for RLS.

**"How do you make the webhook safe?"**
Four things:
- It checks Stripe's signature first.
- `begin_webhook_event` records each event id, so a repeat isn't processed twice; a failed or stalled one can be retried.
- It always fetches the subscription from Stripe, so order doesn't matter.
- `apply_stripe_subscription` won't let an old, dead subscription overwrite a newer live one.

**"What if the webhook fails?"**
It returns 500, so Stripe retries for days. The error is saved in `webhook_events.error` and shown in Stripe's dashboard. The 3-day grace period means a short outage doesn't lock anyone out.

**"How do you stop free users creating more events?"**
In the database. A trigger on `events` locks per owner, counts their events and compares with `max_events_for`, which returns 1000 for Premium. The action checks too, for a friendly message, but the mobile app writing directly to Supabase can't get around the trigger.

**"How did you build billing without a Stripe account?"**
The webhook logic takes its Stripe and database calls as parameters, so tests use Stripe's real signature code with fake keys and fake data. The site checks for all the Stripe settings and shows "coming soon" until they're there. When the founder added the keys, it worked on the first real test checkout.

**"Tell me about a bug."**
After the founder subscribed, they couldn't find how to create a second event. The only "create event" button was on the empty dashboard, and my browser test typed the address directly, so it passed. I added "New event" links and changed the test to click the link.

**"What would you improve?"**
- Slice 13b: extra events become read-only when Premium ends, enforced in RLS.
- Branch protection on `main`.
- Emails for trial ending and failed payments (Slice 21b).
- In-app purchases through RevenueCat (Slice 24).
