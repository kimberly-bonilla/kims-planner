# Slice 13b: Read-only extra events after Premium ends (development notes)

**PRD requirements:**
- **EVT-1:** free users get one event. Someone who made several events with Premium keeps them all, but can only edit one once Premium ends.
- **PRM-2:** cancelling keeps the user's data.
- **NFR-3 / TEC-2:** the rule is enforced in the database (Row Level Security), not just by hiding buttons.

**Founder decisions (Dec 11, 2026):**
- **One editable event, the "kept" event.** The others become read-only; nothing is deleted.
- **Until the user chooses, the kept event is their soonest upcoming event** (nearest date from today), else the event they created first if every date has passed.
- **They can choose a different kept event once every 30 days.** An automatic default doesn't count as a choice.

**Shipped across two PRs:**
- **PR #38** (`1433a77`, merged as `1f68106`): the slice. It was merged before CI finished, and CI then failed on the PR and on `main`: 58 browser tests passed, and the new read-only step of the Premium test failed on desktop and phone (see Bugs). Lint, type check, unit tests and the new database tests passed. Vercel deployed it.
- **PR #39** (`67088a4`, merged as `31832fb`): switching events from the banner now returns to the same page, and the test checks the page you land on. CI on the PR passed every step, **60 of 60** browser tests, including the fixed read-only step on desktop and phone. It was merged before CI finished. CI on `main` then failed at **Start local Supabase** (the temporary database didn't start), before any of our tests ran; the code is identical to the PR's. Re-running the failed job passed every step, **60 of 60** browser tests, so `main` is green.

**Live:** https://kims-planner-kimberlyb.vercel.app. The migration `20261212005841_read_only_events.sql` was applied to the live database before the merge. Checked:
- `profiles.kept_event_id` and `kept_event_chosen_at` exist, and clients can't write them (the only writable profile columns are still name, default currency and `active_event_id`).
- Every add, change and delete policy on `events`, `guests`, `budget_categories`, `expenses`, `saved_vendors`, `tasks` and `appointments` uses `is_event_editable`. Creating an event still uses the Slice 2 limit trigger.
- `is_event_editable`, `my_kept_event` and `choose_kept_event` are callable by signed-in users. `kept_event_for` is internal. All are `security definer`.
- The profile ownership trigger is enabled. No profile had a kept event yet.

---

## 1. Problem it solves

Slice 13a let Premium users create unlimited events, and cancelling kept them all. Nothing stopped a cancelled user editing every event for free, so Premium's main benefit could be kept without paying. Slice 13b finishes the rule from the plan:

- **Without Premium, one event stays editable.** The rest can be opened and read, but not changed.
- **Read-only events show a banner:** which event is editable, **Get Premium to edit every event**, and **Edit this event instead** (with a confirmation, and the 30-day rule).
- **Editing controls disappear** on read-only events: add, edit and delete buttons, RSVP pickers, checklist ticks, vendor statuses, appointment editing and the event details form.
- **Plan & billing** has an **Event you can edit** section for free and cancelled users with several events.
- **Switching stays on the same page:** choosing a different event from the Guests page leaves you on that event's Guests page, now editable.
- **Getting Premium again** makes every event editable at once.

## 2. User problem or business need

- **User:** "If I stop paying, don't delete my wedding plans." Everything stays, readable at any time, and one event keeps working fully on the free plan.
- **Business:** Premium has to be worth keeping. Unlimited *editable* events is the Premium feature; viewing past work is free. Being generous with data (nothing deleted, a choice of event, switching allowed) avoids feeling punitive while still giving a reason to resubscribe.

## 3. Database tables involved and why they exist

### `profiles` (two new columns)
| Column | Why |
|---|---|
| `kept_event_id` | The event that stays editable without Premium. References `events`; deleting the event clears it. |
| `kept_event_chosen_at` | When the user last chose. `null` when the value was set automatically. Drives the 30-day rule. |

Clients can't update either column; only the functions below write them. The existing trigger (`profiles_check_active_event`) now also checks that `kept_event_id` is the user's own event (`kept_event_not_owned`).

**Why not reuse `active_event_id`?** The plan said to, but in 13a `active_event_id` became "the event picked last in the switcher". If it also decided editability, a cancelled user could edit every event just by switching between them. Two columns keep "what I'm looking at" separate from "what I can edit".

### Functions
| Function | Purpose |
|---|---|
| `kept_event_for(user)` | The kept event: the user's choice, else the soonest upcoming event, else the first one created. Internal only. |
| `is_event_editable(event)` | The signed-in user's own event, and either Premium (`is_premium`) or the kept event. Used by every write policy. |
| `my_kept_event()` | Called by the app on event pages. Returns the kept event. Without Premium and with several events, it **fixes** the automatic default by saving it. With Premium, it clears an automatic (not chosen) value, so the soonest-upcoming rule applies again next time Premium ends. |
| `choose_kept_event(event)` | The user's choice. Locks the profile row, refuses someone else's event (`event_not_found`), does nothing if it's already the kept event, and refuses a second change within 30 days (`kept_event_locked`). |
| `confirm_saved_vendor` (changed) | Refuses a read-only event (`event_read_only`). It's `security definer`, so RLS alone wouldn't stop it. |
| `seed_starter_tasks` (changed) | Adds no starter checklist to a read-only event (returns 0). |

### Policies
Every insert, update and delete policy on the seven event tables was dropped and recreated with `is_event_editable(event_id)` in place of `is_event_owner(event_id)`. Read policies are unchanged, so read-only events stay fully visible.

## 4. API endpoints involved and their purpose

No API Routes. Server Actions:

| Action | Purpose |
|---|---|
| `chooseKeptEvent(formData)` | Calls `choose_kept_event`, refreshes the app and returns to an in-app page (checked with `isSafeAppLink`): the page the banner was on, or Plan & billing. |
| Every write action (24) | Guests, budget, checklist, calendar, saved vendors, Confirm Vendor and event details now check `isEventReadOnly(eventId)` first and return a clear message: "This event is read-only on the free plan…". |

Reads (`lib/event-access.ts`):
- `getEventAccess(eventId)` returns `{ editable, premium, keptEventId, changeAvailableOn }`. It's cached per request.
- `isEventReadOnly(eventId)` asks the database (`is_event_editable`), and only says "read-only" for the user's own event. Someone else's event keeps the normal "not found" errors.

## 5. Files created or modified and why they are important

### Database
- `20261212005841_read_only_events.sql`: the columns, trigger update, four new functions, two updated functions, and 19 recreated policies.

### Shared logic (`packages/core/src/premium.ts`)
- `KEPT_EVENT_CHANGE_DAYS` (30), `READ_ONLY_EVENT_MESSAGE`.
- `canEditEvent(eventId, { premium, keptEventId })`: the same rule as `is_event_editable`, for deciding what to show.
- `keptEventChangeAvailableOn(chosenAt, now)`: when the next change is allowed, or `null` if it is now.

### Web app
- `lib/event-access.ts`: event access for pages, and the read-only check for actions.
- `app/(app)/app/events/[eventId]/layout.tsx` (new): wraps every page of an event, shows the banner, and provides the read-only flag.
- `components/events/event-read-only.tsx`: a small React context (`EventReadOnlyProvider`, `useEventReadOnly`).
- `components/events/read-only-banner.tsx`: the banner, with a native `<details>` confirmation for switching.
- `components/forms/current-path-input.tsx` (PR #39): a hidden field with the current page (`usePathname`), so the action can return there.
- Pages and components that hide editing when read-only: guest list and RSVP pill, budget, checklist, calendar (appointments become non-clickable), My vendors, favorite button, event details (a disabled `<fieldset>`), dashboard ("View event details").
- `app/(app)/app/settings/billing/page.tsx`: the **Event you can edit** card.
- `app/(app)/app/vendors/page.tsx` and `[vendorId]/page.tsx`: favorites now go to the **current** event (a 13a bug, see Bugs), and respect read-only.
- `lib/auth.ts`: `requireUser()` also returns `keptEventChosenAt`.
- `docs/implementation-plan.md`: decision 7 records the founder's choices.

### Tests
- `packages/core/src/premium.test.ts` (2 new), `tests/integration/read-only-events.int.test.ts` (new), `e2e/premium.spec.ts` (extended).

## 6. Authentication flow step by step

**Opening a read-only event**
1. The event layout calls `getEventOr404` (RLS: own events only) and `getEventAccess`.
2. `getEventAccess` loads Premium status (`subscriptions`, own row) and calls `my_kept_event()` as the user. `auth.uid()` decides whose kept event it is.
3. Not Premium and not the kept event: the banner shows and pages hide their controls.

**Writing to an event**
1. The action calls `requireUser()`, validates ids, then `isEventReadOnly(eventId)`.
2. If it gets past that (for example a stale tab), RLS checks `is_event_editable` on the row. Inserts fail with `42501`; updates and deletes match no rows.

**Choosing a different event**
1. The form posts `chooseKeptEvent` with the event id.
2. `choose_kept_event` uses `auth.uid()`, never an id from the form, checks ownership and the 30-day rule, then saves.

## 7. How the feature works from the user's perspective

1. **Priya** has a wedding and a shower from her Premium trial. She cancels, and the period ends.
2. **She opens the shower.** A banner reads "This event is read-only… you can edit one event: Priya's wedding". The guest list still shows everyone with their RSVPs, but there's no **Add guest** button, and RSVPs are labels, not pickers.
3. **The wedding works as before.** Both dates were the same, so the default is the event she created first.
4. **She'd rather plan the shower:** **Edit this event instead** explains that the wedding becomes read-only and the choice is limited to once every 30 days. She confirms with **Edit Priya's shower**.
5. **Now the wedding shows the banner,** with "You can choose a different event to edit on January 10, 2027."
6. **Plan & billing** shows **Event you can edit**: the shower, and when it can change.
7. **She resubscribes:** the banners disappear and both events are editable.

## 8. How the feature works technically

- **One rule, one place:** `is_event_editable` in SQL is used by 19 policies and two definer functions. The app's `canEditEvent` mirrors it only to decide what to show.
- **The default is computed, then fixed:** `kept_event_for` picks the soonest upcoming event. Once Premium has ended, `my_kept_event` saves that choice the first time an event page loads. Without this, changing the kept event's date to the past would quietly move editability to another event, and lock the one just changed.
- **A React context, not prop drilling:** the event layout provides `readOnly`. Each client manager calls `useEventReadOnly()` and hides its controls. Server pages call `getEventAccess` directly (cached, so the layout and page share one lookup).
- **Friendly errors before RLS:** a database check at the start of each action turns a refusal into a sentence. RLS remains the real guard.
- **No JavaScript needed:** the banner's confirmation is a `<details>` disclosure with a plain form, and the event form is disabled with `<fieldset disabled>`.

## 9. Security considerations implemented

- **RLS on every write** to every event table; reading is unchanged.
- **Definer functions check too:** Confirm Vendor and the starter checklist bypass RLS by design, so they check `is_event_editable` themselves.
- **No client writes to the kept columns:** only `choose_kept_event` and `my_kept_event` change them, using `auth.uid()`.
- **Ownership enforced twice:** the functions check the owner, and the profile trigger refuses another user's event.
- **The 30-day rule is in the database,** with a row lock, so two requests at once can't both switch.
- **Redirects stay in the app:** `chooseKeptEvent` only returns to `/app/...` paths.
- **Internal helper hidden:** clients can't call `kept_event_for`.

## 10. Tests added

**Unit tests (`premium.test.ts`): 2 new (core now 203)**
- `canEditEvent`: Premium edits everything; otherwise only the kept event.
- `keptEventChangeAvailableOn`: never chosen, chosen 11 days ago (date of the next change), exactly 30 days ago (allowed), long ago, and an invalid date.

**Database integration tests (`read-only-events.int.test.ts`, local Supabase): 7**
1. With Premium every event is editable.
2. After Premium ends, only the soonest upcoming event is editable.
3. The read-only event can be read but not changed (insert refused, update and delete affect nothing, event and tasks too), while the kept event still works.
4. The automatic choice doesn't move when the kept event's date changes.
5. The user can choose a different event, but not twice within 30 days, and can't write the columns directly.
6. Nobody can choose or edit someone else's event.
7. Premium again makes every event editable.

**Browser test (`premium.spec.ts`), desktop and phone, extended**
- After cancelling: the shower's guest page shows the banner with a link to the wedding and no **Add guest**; axe check.
- The wedding has no banner and does have **Add guest**.
- Plan & billing shows the wedding as the event to keep editing; axe check.
- **Edit this event instead** → **Edit Priya's shower**: you stay on the shower's Guests page, the banner disappears and **Add guest** appears.
- The wedding now shows the banner with the date a change is allowed again.

**Local checks:**
- **PGlite:** all migrations applied, then 62 checks:
  - editability with and without Premium;
  - reading everywhere;
  - inserts refused on all six child tables, and updates and deletes affecting nothing;
  - Confirm Vendor and starter tasks;
  - the fixed default after a date change;
  - client writes refused;
  - choosing, the 30-day lock and a later change;
  - other users, and signed-out visitors;
  - resubscribing, clearing automatic values, a single event, and deleting the kept event.
- **A throwaway preview page** (in a temporary copy, never committed): the banner in both states and a read-only guest list, with screenshots, axe (no violations) and no sideways scrolling at 1280px and 375px. The only button left was the confirm-switch one.
- Lint, type check, a clean production build, and the local browser tests (12 passed; account tests run in CI).

## 11. Bugs encountered

1. **13a saved favorites to the wrong event:** the vendor directory and vendor profile used `events[0]`, a placeholder from Slice 6 ("Premium's switcher will pick the current one"). A Premium user viewing their shower would save vendors to their wedding.
2. **A loophole in the original plan:** making `active_event_id` decide editability would have let a cancelled user edit every event by switching back and forth.
3. **A moving default:** a computed "soonest upcoming" default changes when dates change, so editing the kept event's date to the past would lock it.
4. **My script that added the read-only check to the actions** missed every action whose parameters spanned several lines (14 of 24 found).
5. **Prettier reformatted whole files** when I used it on two files; the project isn't Prettier-formatted.
6. **The PGlite script:** copying its header cut a function in half, and the test appointments were missing the required `time_zone`.
7. **Building would have broken the founder's dev server,** which shares the `.next` folder.
8. **CI failed after the merge:** the Premium test switched events from the shower's Guests page and expected **Add guest**, but the banner always sent the user to the event's dashboard. The test was right about what a user expects; the app was wrong. It couldn't run locally because it needs the local Supabase stack.
9. **PRs merged before CI finished,** again (#38 and #39), so the failure reached `main`.
10. **CI on `main` couldn't start Supabase** after #39, an infrastructure failure unrelated to the code.

## 12. How the bugs were fixed

1. Both directory pages now use `pickCurrentEvent(events, activeEventId)`, the same rule as `/app`, and respect read-only.
2. A separate `kept_event_id`, changed only through `choose_kept_event` with the 30-day rule.
3. `my_kept_event` saves the default once Premium has ended (with `kept_event_chosen_at` left `null`, so it doesn't start the 30-day clock). It clears an automatic value when Premium returns. A PGlite check and an integration test cover the date change.
4. Matched the function name first, then checked the whole signature for `eventId: string`. All 24 found, and each insert was checked in the diff.
5. Reverted with `git checkout` and edited by hand.
6. Restored the missing lines and added `time_zone`.
7. Built and ran the browser tests from a temporary copy of `apps/web` in a separate folder on port 3100, then deleted it.
8. **Follow-up PR:** the banner's form sends the current page (`CurrentPathInput`, using `usePathname`, which also works in the server render), with the dashboard as a fallback. The test now also checks the URL after switching. Checked in a temporary build: the field holds the current page in the server HTML, after hydration and with JavaScript off.
9. **No code change.** Branch protection on `main` would stop merges before CI passes; this time it would have kept a failing test off `main`.
10. **No code change:** re-running the failed job on GitHub passed (60 of 60).

## 13. Key technical decisions and why they were chosen

- **Enforce in RLS, not in the UI:** the plan's acceptance criterion, and the only rule the mobile app (Slice 23) can't bypass.
- **Replace the write policies instead of adding restrictive ones:** one clear policy per operation, readable on its own. Read policies stay on `is_event_owner`.
- **A separate kept event column:** viewing and editing are different questions (see Bugs 2).
- **Fix the default lazily:** no background job is needed to notice when Premium ends (it ends by time, with a 3-day grace). The first event page load after that saves the default.
- **Allow choosing in advance:** a cancelled user who still has Premium can pick which event to keep from Plan & billing.
- **Hide controls rather than disable them:** pages stay readable (status labels instead of greyed-out pickers), and nothing looks broken. The event details form is the exception: disabled fields still show every value.
- **A confirmation before switching:** the 30-day lock makes it a consequential choice, so the banner explains what happens first.
- **Appointments become non-clickable** instead of opening a read-only dialog: simpler, at the cost of notes being hidden (see improvements).

## 14. What I learned from this slice

- **Read the plan against what was actually built:** `active_event_id` meant something different by the time 13b started, and reusing it would have opened a loophole.
- **A computed default needs a "freeze" moment** if the inputs can change under the user.
- **`security definer` functions skip RLS,** so every rule enforced by policies needs repeating inside them.
- **A small context plus `useEventReadOnly()`** kept a change touching seven screens to a line or two in each.
- **Mechanical edits need a count:** "14 of 24" was only noticed because I knew how many to expect.
- **Write the test from the user's point of view:** "after switching I'm still on Guests" caught a real UX problem that my own reading of the code had missed.
- **Leftover placeholders become bugs:** the Slice 6 `events[0]` comment was a promise that 13a forgot to keep.

## 15. Resume talking points

- Built plan-downgrade handling for a Next.js and Supabase SaaS: after a subscription ends, extra events become read-only. It's enforced by PostgreSQL Row Level Security on seven tables and two `security definer` functions, and no data is deleted.
- Designed a user-chosen "editable event" with a database-enforced 30-day change limit, a default that's fixed once the plan lapses, and a read-only UI with a context-driven pattern across seven screens.
- Covered it with 62 PGlite checks, 7 RLS integration tests and an end-to-end downgrade flow on desktop and mobile with axe checks.

## 16. Interview talking points

**"What happens when someone cancels?"**
Nothing is deleted. Without Premium they can edit one event, by default their soonest upcoming one, and every other event is read-only. They can choose a different event once every 30 days, or resubscribe to edit everything again.

**"How is read-only enforced?"**
In the database. Every insert, update and delete policy on the event tables calls `is_event_editable(event_id)`, which checks ownership and then either Premium or the kept event. The UI hides controls and the actions explain refusals, but RLS is the guard, so the future mobile app can't bypass it.

**"What did you have to watch out for?"**
Three things:
- **Definer functions:** Confirm Vendor runs with elevated rights, so it needed its own check.
- **The switcher loophole:** reusing the last-viewed event would have let users rotate edits.
- **The moving default:** a computed default could shift if a date changed, so it's saved once Premium has ended.

**"Tell me about a test that caught something."**
The end-to-end test switched events from the Guests page and expected to keep working there. The app sent people to the dashboard instead. The fix was a hidden field with the current path from `usePathname`, which works in the server render too, so it needs no JavaScript.

**"Tell me about a bug."**
While building this I found that the vendor directory still saved favorites to the user's first event, a placeholder from an earlier slice. With 13a's multiple events, a user looking at their shower would save vendors to their wedding. It now uses the same "current event" rule as the rest of the app.

**"What would you improve?"**
- Let read-only appointments open in a view-only dialog, so their notes are visible.
- Email the user when Premium ends, saying which event stays editable (Slice 21b).
- Show "read-only" next to events in the switcher.
- Branch protection on `main`.
