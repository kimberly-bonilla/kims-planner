# Slice 2: Create and edit an event (development notes)

**PRD requirements:** EVT-1 (free plan: 1 event; Premium: unlimited; downgrade keeps events), EVT-2 (event fields), EVT-3 (event types including a custom "Other"), EVT-4 (edit any field at any time). Also the founder decision to support **CAD and USD**, chosen per event with a default in account settings.
**Shipped:** PR #4 (`2146f0d`, merged as `ba163a3`), plus the follow-up fix on branch `fix-slice-2-other-validation` (see sections 11 and 12).
**Live:** https://kims-planner-kimberlyb.vercel.app

---

## 1. Problem it solves

Slice 1 gave people an account, but nothing to plan. Every planning feature hangs off an **event**: guests, budget, vendors, checklist, calendar and Premium vendor outreach. Slice 2 creates that anchor:

- A user can create their event (name, type, date, city, venue, currency) and edit it whenever plans change.
- The app enforces the **business rule** behind the subscription: free users get exactly one event.
- Every amount in later slices can be shown as **CA$** or **US$**, because each event stores its currency.

## 2. User problem or business need

- **User:** "I'm planning my sister's bridal shower in Montreal on June 15. I want one place that knows that, and I want to fix it when the venue changes."
- **Business:** the free and Premium split depends on an event limit (PRD section 4). If the limit can be bypassed, Premium loses one of its selling points, so it has to be enforced on the server, not just hidden in the UI.
- **Market:** the founder sells in Canada and the US. Showing "$5,000" without saying which dollar is a real source of confusion, so the currency is explicit everywhere.

## 3. Database tables involved and why they exist

All changes are in `supabase/migrations/20261128003948_events.sql`.

### New enum types
- **`currency_code`** (`cad`, `usd`): a Postgres enum, so an invalid currency can't be saved, even by a buggy client.
- **`event_type`** (`wedding`, `engagement_party`, `bridal_shower`, `baby_shower`, `graduation_party`, `birthday_party`, `anniversary`, `corporate_event`, `other`): the exact list from the PRD.

### `public.events` (new)

| Column | Type / rule | Why |
| --- | --- | --- |
| `id` | `uuid`, default `gen_random_uuid()` | Unguessable IDs in URLs (`/app/events/<uuid>`). |
| `owner_id` | `uuid`, **default `auth.uid()`**, references `auth.users`, on delete cascade | Who owns the event. Filled in by the database from the session, so the client never sends it. |
| `name` | text, 1 to 100 characters | "Jordan & Sam's Wedding". |
| `type` | `event_type` | Drives later behaviour (for example checklist templates). |
| `custom_type` | text, 1 to 60, nullable | The user's own words when type is "Other" ("Retirement party"). |
| `event_date` | `date`, between 2000-01-01 and 2100-12-31 | A calendar **date**, not a timestamp, so it never shifts across time zones. |
| `city`, `venue` | text, nullable | Optional; many people don't know their venue yet. |
| `currency` | `currency_code`, required | Label for all money in this event. Never converted. |
| `created_at`, `updated_at` | `timestamptz` | `updated_at` maintained by the reused `set_updated_at()` trigger from Slice 1. |

**Check constraint `events_custom_type_matches_type`:** `custom_type` must be set when `type = 'other'` and must be `NULL` otherwise. The database itself keeps the data consistent.

**Index `(owner_id, created_at)`:** every query is "my events, oldest first", and it also speeds up the limit check.

### `public.profiles` (changed)
- **`default_currency currency_code not null default 'usd'`**: the currency new events start with. Editable in account settings.
- **Grant widened to `update (display_name, default_currency)`**: still no update on `is_admin`.

### Functions and triggers
- **`max_events_for(user_id)`** returns `1` today. It's a deliberate hook: Slice 13 changes it to look at the subscription and return "unlimited" for Premium. Execute is revoked from client roles, so nobody can probe another user's plan through the API.
- **`enforce_event_limit()` plus a `before insert` trigger**: counts the owner's events and raises `event_limit_reached` when the limit is hit. It takes a **per-owner advisory lock** first so simultaneous requests can't both slip through.

## 4. API endpoints involved and their purpose

As in Slice 1, in-app changes use **Server Actions** and pages read data in **Server Components**. No new API routes.

| Endpoint | Kind | Purpose |
| --- | --- | --- |
| `createEvent(prev, formData)` | Server Action (`app/(app)/app/events/actions.ts`) | Validates with `eventSchema`, does a friendly early limit check, inserts, redirects to `/app/events/{id}`. Maps the database's `event_limit_reached` error to the upgrade message. |
| `updateEvent(eventId, prev, formData)` | Server Action (bound with `.bind(null, event.id)`) | Validates the id is a UUID and the input with `eventSchema`, then updates. RLS limits it to the owner's row. Returns "Your changes are saved." with the cleaned values. |
| `updateAccountSettings(prev, formData)` | Server Action (`app/(app)/app/settings/actions.ts`) | Validates name and default currency with `accountSettingsSchema`, then updates the user's profile. |
| `getMyEvents()` | Server-only data helper (`lib/events.ts`) | "My events, oldest first". Cached per request. |
| `getEventOr404(id)` | Server-only data helper | One event, or Next's `notFound()` for bad IDs, missing events, **and other users' events**. |

## 5. Files created or modified and why they are important

### Database
- **`supabase/migrations/20261128003948_events.sql`:** enums, `events` table, RLS, column grants, check constraint, `default_currency`, and the limit trigger. The heart of the slice.

### Shared logic (`packages/core/src`)
- **`events.ts`:**
  - `EVENT_TYPES` (value and label list).
  - `eventSchema` (Zod validation and normalisation).
  - `canCreateEvent` and `FREE_PLAN_EVENT_LIMIT`.
  - `EVENT_LIMIT_MESSAGE`.
  - `eventTypeLabel`.
  - `eventToRow` and `eventToFormValues` (camelCase form ↔ snake_case database).
  - `formatEventDate` (time-zone-safe).
- **`money.ts`:** `CURRENCIES`, `CURRENCY_OPTIONS`, `formatMoney(cents, currency)` (always "CA$" or "US$"), `isCurrency`.
- **`profile.ts`:** `accountSettingsSchema`.
- **`events.test.ts`, `money.test.ts`, `profile.test.ts`:** unit tests.

### Server helpers (`apps/web/lib`)
- **`events.ts`:** `getMyEvents` and `getEventOr404`, both `server-only` and wrapped in React `cache()`.
- **`auth.ts` (modified):** `requireUser()` now also returns `defaultCurrency`, falling back to USD if the value is missing or unexpected.

### Pages and actions (`apps/web/app/(app)/app`)
- **`page.tsx` (modified):** if the user has an event, redirect to it. Otherwise show the "Create your event" button, which is now enabled.
- **`layout.tsx` (modified):** loads the current event to build the navigation.
- **`events/actions.ts`:** `createEvent` and `updateEvent`.
- **`events/new/page.tsx`:** the create form, or "You already have an event" with the upgrade message when the limit is reached.
- **`events/[eventId]/page.tsx`:** event home (type, name, date, place, Edit button). Slice 3 turns it into the dashboard.
- **`events/[eventId]/settings/page.tsx`:** the edit form, pre-filled.
- **`settings/actions.ts` and `settings/account/page.tsx`:** account settings.

### Components (`apps/web/components`)
- **`forms/field.tsx` (new, shared):** `Field`, `SelectField`, `FormMessage`. They wire up the label, `aria-invalid`, `aria-describedby`, hint and error once, so every form is accessible by default.
- **`forms/submit-button.tsx` (new):** shows "Saving…" while the action runs.
- **`ui/select.tsx` (new):** a styled **native** `<select>`.
- **`events/event-form.tsx`:** one form for create and edit. Choosing "Other" reveals the custom type field.
- **`settings/account-settings-form.tsx`:** name, read-only email, default currency.
- **`auth/auth-form.tsx` (modified):** now uses the shared field components.
- **`app-shell/nav-items.ts`, `app-nav.tsx`, `app-shell.tsx` (modified):** navigation is built per event (Home, Event details, Account) with new icons.
- **`app-shell/user-menu.tsx` (modified):** adds an "Account settings" link.

### Tests
- **`apps/web/tests/integration/events-rls.int.test.ts`:** 13 database tests.
- **`apps/web/e2e/events.spec.ts`:** 2 full browser flows.

## 6. Authentication flow step by step

Slice 2 adds no new login logic; it **uses** Slice 1's. Here's how identity and authorisation apply to an event request.

**Opening `/app/events/<id>`**
1. **Middleware** (Slice 1) reads the session cookies, verifies and refreshes the token with `getClaims()`. No session means a redirect to `/login?next=/app/events/<id>`.
2. The **layout** calls `requireUser()` (`getUser()`, an authoritative check with Supabase Auth) and `getMyEvents()` to build the navigation.
3. The **page** calls `getEventOr404(id)`:
   - It checks `id` is a UUID (`notFound()` if not, which avoids a database error for `/app/events/abc`).
   - It queries `events` with the **user's own session**, so Postgres runs the RLS policy `auth.uid() = owner_id`.
   - Another user's event returns **no row**, which becomes a 404. The response is the same as for an event that doesn't exist, so it never reveals that the event is there.

**Creating an event**
1. The form posts to `createEvent`.
2. `requireUser()` confirms the session.
3. Zod validates. The app counts the user's events for a friendly message.
4. The `insert` goes to Postgres as the user:
   - `owner_id` defaults to `auth.uid()` (the client can't set it; the column isn't granted).
   - The RLS `insert` policy checks `owner_id = auth.uid()`.
   - The trigger takes a per-owner lock and enforces the limit.
5. On success the app redirects to the new event.

**Editing an event:** `updateEvent` runs the same checks. RLS `using` and `with check` both require `owner_id = auth.uid()`, so you can only edit your own event and can't move it to someone else.

## 7. How the feature works from the user's perspective

1. After signing up, the dashboard shows **"Let's create your first event"** with a **Create your event** button.
2. The form asks for **event name**, **event type**, **event date**, **city (optional)**, **venue (optional)** and **currency**. Currency is pre-selected from the account's default.
3. Choosing **Other** reveals **"What kind of event is it?"**, which is then required.
4. Mistakes appear next to the right field ("Give your event a name.", "Choose the event date.").
5. After creating, you land on the **event page**: type, name, the date written out ("Thursday, June 15, 2028"), and venue and city.
6. **Edit event details** opens the same form pre-filled. Save shows **"Your changes are saved."**
7. Visiting `/app` later takes you straight to your event.
8. Trying to create a second event on the free plan shows **"You already have an event"**, with the upgrade message and a link back.
9. **Account settings** (account menu, or "Account" in the nav) lets you change your name and **default currency**.
10. Phones get a bottom tab bar (Home, Event details, Account). Laptops get a side menu.

## 8. How the feature works technically

- **Validation lives in `packages/core`** (`eventSchema`). The schema doesn't just validate, it **normalises**:
  - It trims text and turns empty optional fields into `null`.
  - It clears a leftover `customType` when the type isn't "Other".
  - So the database receives one consistent shape. `eventToRow` maps camelCase to snake_case.
- **Defense in depth for every rule:**
  - **UI:** `required`, `maxLength`, and the native date `min` and `max`.
  - **Zod**, on the server.
  - **Postgres:** enums, length checks, the custom-type check constraint, RLS, column grants and the limit trigger.
- **The limit is enforced twice, on purpose:**
  - **App:** `canCreateEvent(count)` gives a fast, friendly message before inserting.
  - **Database:** the trigger is the real guarantee, including against direct API calls and race conditions.
- **Race-safe limit:**
  - Without a lock, two simultaneous inserts can each count 0 and both succeed.
  - `pg_advisory_xact_lock(hashtextextended(owner_id::text, 0))` serialises inserts **per user** (other users aren't blocked), and the lock is released when the transaction ends.
- **Forms use React 19 `useActionState`:**
  - The server returns `{ status, message, fieldErrors, values }`.
  - React 19 resets uncontrolled form fields after an action, so the form is keyed by the result (`key={JSON.stringify(state)}`) and remounts with the values the server returned. Errors keep what the user typed, and success shows the saved, cleaned values.
  - The event type `<select>` is **controlled** so "Other" can show and hide the custom field instantly.
- **Bound Server Action for edit:** `updateEvent.bind(null, event.id)`. The event id travels with the action instead of in a hidden form field, and it's still re-validated on the server.
- **Dates are `date`, not `timestamptz`.** An event on June 15 is June 15 everywhere. `formatEventDate` formats in UTC so a viewer in Vancouver doesn't see June 14.
- **Money is integer cents with an explicit currency.** `formatMoney(123456, "cad")` gives `"CA$1,234.56"`. The budget slice will use it.
- **Caching:** `getMyEvents` and `getEventOr404` use React `cache()`, so the layout, page and `generateMetadata` share one query per request. Actions call `revalidatePath("/app", "layout")` after changes.

## 9. Security considerations implemented

| Risk | What we did |
| --- | --- |
| Reading another user's event | RLS `select` policy `auth.uid() = owner_id`. Pages use `notFound()`, so other users' events look exactly like non-existent ones (no information leak). |
| Editing another user's event | RLS `update` with both `using` and `with check` on ownership. The update action also gets 0 rows back and shows a generic error. |
| Creating events in someone else's name | `owner_id` defaults to `auth.uid()`, isn't in the insert grant, and the insert policy re-checks it. Tested. |
| Transferring ownership | `owner_id` isn't in the update grant, and `with check` blocks it. Tested. |
| Bypassing the free limit through the API | Database trigger, not just UI. Tested with a direct insert. |
| Race condition on the limit | Per-owner advisory lock. Tested with 3 simultaneous inserts: exactly 1 succeeds. |
| Probing other users' plans | `execute` on `max_events_for` revoked from client roles. Tested. |
| Invalid or garbage data | Zod on the server plus Postgres enums, check constraints and length limits. |
| Bad IDs in URLs | UUID check before querying, so a 404 instead of a database error or stack trace. |
| Making yourself admin | Still blocked after widening the profile grant. Re-tested. |
| Leaking errors | Database errors become a generic "Something went wrong saving your event." |
| Tests touching production | Integration and E2E tests only run against the local Supabase in CI (`hasLocalSupabase`, `E2E_SUPABASE=local`). |

## 10. Tests added

**Unit tests (Vitest, `packages/core`): 24**
- `eventSchema`:
  - Trims and normalises.
  - "Other" requires a custom type and keeps it.
  - A leftover custom type is dropped.
  - Friendly errors for missing fields.
  - Rejects `2028-02-30`, `15/06/2028`, 1999 and 2101.
  - Accepts a leap day and rejects EUR.
  - **Regression test:** "Other" shows its error *together with* other errors (see bug 1).
- `canCreateEvent`: first allowed, second blocked, a higher limit respected.
- `eventTypeLabel`, the row mapping round trip, and `formatEventDate` (no time-zone shift).
- `formatMoney`: CA$ vs US$, zero, cents, negatives, rounding, NaN.
- `isCurrency`.
- `accountSettingsSchema`: trims, rejects an empty name and unknown currency.

**Database integration tests (`events-rls.int.test.ts`, local Supabase): 13**
1. `owner_id` is set automatically.
2. The owner can read their event.
3. Other users and signed-out visitors can't see it.
4. The owner can edit every field (including switching to "Other").
5. Another user can't edit it.
6. The owner can't hand it to someone else.
7. A user can't create an event owned by someone else.
8. A second event is blocked through the API (`event_limit_reached`).
9. The limit holds under 3 simultaneous inserts.
10. The "Other" and custom-type rule is enforced by the database.
11. Users can't call `max_events_for`.
12. `default_currency` defaults to USD and the user can change it.
13. The user still can't make themselves admin.

**Browser tests (Playwright, `events.spec.ts`): 2 flows, each on desktop and phone**
- **Full flow:**
  - Set default currency to CAD, then the new-event form pre-selects CAD.
  - Validation errors.
  - Create an "Other" event, then check the event page.
  - `/app` now redirects to the event.
  - Edit every field and confirm it persists after reload.
  - A second event is refused.
  - Accessibility checks on the create, event and edit pages.
- **Isolation:** a second user in a separate browser gets **404** for the first user's event and its settings page, and `/app/events/not-a-real-id` is a 404.

## 11. Bugs encountered

1. **The "Other" error didn't show on the first submit** (caught by CI, after PR #4 was merged). Choosing "Other" and leaving the name and date empty showed "Give your event a name." and "Choose the event date." but **not** "Tell us what kind of event it is." The user would fix two fields, submit again, and only then be told about the third. Cause: in Zod, **object-level refinements are skipped while any field in the object is invalid**, and the "Other" rule was an object-level check.
2. **`Could not load events: Could not find the table 'public.events' in the schema cache`** when running locally. The local dev server uses the **live** Supabase project (from `.env.local`), and the Slice 2 migration hadn't been pushed there yet.
3. **`db push` said "Remote database is up to date"** right after I'd confirmed a pending migration. It had just been applied by another `db push` (from your terminal), so it looked like a failure but wasn't.
4. **OneDrive locked `.next` again** (`EINVAL: invalid argument, readlink …\.next\…`), twice, which blocked the dev server and the Playwright web server.
5. **The old sign-up field component had a dangling `aria-describedby`.** When a field showed an error, it still pointed at the hint's id even though the hint was no longer rendered. Found while extracting the shared field component.
6. **PR #4 was merged while its checks were red,** so `main` has the validation bug until the fix is merged (the same process issue as Slice 1).

## 12. How the bugs were fixed

1. **Validation:**
   - Wrote a failing unit test first that expects all three errors at once, and confirmed it failed.
   - Changed the rule to a `.refine(..., { when })` that runs whenever `type` and `customType` themselves parsed, even if other fields failed.
   - Moved the "clear customType for other types" step to a separate `.transform` after it.
   - All 49 core tests pass. The fix is on `fix-slice-2-other-validation`.
2. **Missing table:** ran `npx supabase db push --remote --dry-run` to confirm exactly one pending migration, then pushed. Verified with `supabase migration list` (all three applied) and by probing the table: signed-out access now gets "permission denied" instead of "table not found".
3. **"Up to date":** checked the facts instead of re-running blindly. `migration list` showed `20261128003948` applied remotely.
4. **OneDrive:** deleted `apps/web/.next` each time. The permanent fix is moving the repo out of OneDrive (for example `C:\dev\kims-planner`).
5. **`aria-describedby`:** the shared `FieldFrame` only references the hint when it's actually rendered (`hint && !error`).
6. **Process:** fix forward with a PR, and **wait for green checks before merging**. A GitHub branch protection rule on `main` ("require status checks to pass") would make this automatic.

## 13. Key technical decisions and why they were chosen

- **Enforce the event limit in the database (trigger), not only in the app:** Server Actions, the future mobile app (which talks to Supabase directly), and any direct API call all go through the same rule. Slice 23 needs this for mobile anyway.
- **A `max_events_for()` function as the extension point:** Slice 13 (Premium) only changes one function; the trigger, the actions and the tests stay the same.
- **An advisory lock rather than `SERIALIZABLE` isolation or a unique constraint:** it's simple, scoped to one user, and released automatically at the end of the transaction. A unique constraint can't express "at most N rows".
- **`owner_id` defaulted by the database:** one less field the client can lie about.
- **Postgres enums for type and currency:** invalid values are impossible. The trade-off is that adding a value needs a migration, which is acceptable for a fixed PRD list.
- **`date` instead of `timestamptz` for the event date:** events are calendar days, and timestamps cause off-by-one-day bugs across time zones.
- **Per-event currency plus an account default:** a Canadian planner can run a US destination wedding in USD. No conversion, to avoid exchange-rate complexity and confusion.
- **Optional city and venue:** real users often haven't booked a venue when they start. Name, type, date and currency are required because later features depend on them (countdown, checklist due dates, budget labels).
- **One form for create and edit:** the same validation, layout and accessibility, with less code to maintain.
- **Native `<select>` and `<input type="date">`:** free accessibility, the phone's own picker on mobile, and no date-picker library.
- **Shared `Field` components:** accessibility wiring done once, used everywhere (it also fixed an old bug).
- **404 for other users' events instead of 403:** doesn't confirm that a private resource exists.
- **The `/app` redirect to the first event:** free users have exactly one event, so this is the fastest path. Premium's event switcher (Slice 13) will choose the "current" event.

## 14. What I learned from this slice

- **Business rules belong as close to the data as possible.** A rule only in the UI or one API path will eventually be bypassed by another client.
- **"Check then insert" is a race condition.** Two requests can both pass the check. Locks (or constraints) close the gap, and a test with simultaneous requests proves it.
- **RLS answers "which rows", grants answer "which columns", and check constraints answer "which values".** Together they make the database self-defending.
- **Zod refinements and skipped checks:** object-level refinements don't run when a field fails, so cross-field rules need `when` (or field-level placement) to report everything in one pass.
- **Write the failing test before the fix.** It proved the bug was real and now guards against regressions.
- **React 19 resets uncontrolled forms after an action.** You need to return values from the server and remount (or control) the inputs.
- **Dates vs timestamps:** store calendar dates as `date` and format them in UTC.
- **Local dev using the live database means migrations must be pushed before testing locally,** and before the code is deployed. A separate development Supabase project would avoid this coupling.
- **Don't merge on red.** Both slices so far had a failing check that got merged.

## 15. Resume talking points

- Built event management (create, view, edit) for a Next.js 15 and Supabase SaaS, with shared Zod validation used by both the server and (later) a React Native app.
- Enforced the subscription's free-plan event limit in PostgreSQL with a trigger and per-user advisory locks, preventing bypass through direct API calls and race conditions. Verified with concurrent-request integration tests.
- Designed a self-defending schema with Row Level Security, column-level grants, enums and check constraints, so users can't read, modify, reassign or create resources outside their own account.
- Added multi-currency support (CAD and USD) with a per-user default and per-event override, and a currency-explicit money formatter that prevents ambiguous amounts.
- Diagnosed a CI-caught validation bug (Zod skips cross-field rules when other fields fail), reproduced it with a failing unit test first, and fixed it so users see every error in one submit.
- Built reusable, accessible form components (labels, error descriptions, `aria-invalid`) that pass automated WCAG 2.1 AA checks on desktop and mobile.

## 16. Interview talking points

**"How do you enforce plan limits like 'free users get one event'?"**
In the database. A `before insert` trigger counts the user's events and raises `event_limit_reached` above `max_events_for(user)`, which returns 1 today and will check the subscription once Premium exists. The app also checks first, purely for a friendly message. The trigger is the guarantee, because the mobile app and direct API calls never go through my Server Actions.

**"Isn't count-then-insert a race condition?"**
Yes. Two concurrent requests could both count zero. The trigger takes `pg_advisory_xact_lock` keyed on the owner id, so inserts for the same user run one at a time while other users are unaffected, and the lock releases when the transaction ends. My integration test fires three inserts at once and asserts exactly one succeeds.

**"How do you stop users from touching each other's data?"**
- **Which rows:** RLS policies on `owner_id = auth.uid()` for select, insert and update.
- **Which columns:** column grants, so the client can't set `owner_id`, `id` or the timestamps.
- **Who owns new rows:** `owner_id` defaults to `auth.uid()`.
- **In the UI:** pages return 404 for other users' events, so they can't even confirm one exists.

Each of these has an integration test with two real users against a local Supabase.

**"Tell me about a bug."**
CI caught that choosing "Other" with other fields empty didn't show the "Other" error until a second submit. In Zod, object-level refinements are skipped while any field is invalid. I wrote a failing unit test expecting all three errors, then used `refine` with a `when` condition so the cross-field rule runs whenever the two fields it depends on are valid, and moved the clean-up into a separate transform. Lesson: cross-field validation needs explicit thought about partial failures.

**"Why store the event date as `date`?"**
An event is a calendar day. A timestamp at midnight UTC shows as the previous day in North American time zones. `date` plus formatting in UTC means June 15 is June 15 for everyone.

**"How would you add a third currency?"**
Add the enum value in a migration, add it to `CURRENCIES` and the formatter's prefix map, and the forms, validation and database checks all follow, because they read from those single sources.

**"What would you do differently?"**
- A separate development Supabase project, so local work doesn't depend on production migrations.
- Branch protection so red PRs can't merge.
- Moving the repo out of OneDrive.
- Eventually, an event switcher and a delete flow (planned for later slices).
