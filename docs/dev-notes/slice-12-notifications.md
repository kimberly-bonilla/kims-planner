# Slice 12: In-app notifications (development notes)

**PRD requirements:**
- **NTF-1:** a notification centre in the app: a bell with an unread count, a list, and marking notifications read.
- **First trigger (§8):** an RSVP update.
- **Added at the founder's request:** users can delete notifications, one at a time or every read one.

**Shipped across four PRs:**
- **PR #29** (`8569b68`, merged as `a64f858`): the slice itself. CI failed on the PR and on `main` because of a test bug (see Bugs), so the build and browser tests were skipped.
- **PR #30** (`b2bdd22`, merged as `a246ad1`): the database test fix. The database tests passed; the new browser test then failed on a selector and exposed a screen-reader naming bug.
- **PR #31** (`edf9253`, merged as `006a92f`): the Mark read button name and the browser test fix. CI passed: **56 of 56** on the PR; on `main`, 55 passed plus 1 flaky calendar test that passed on retry.
- **PR #32** (`f0014e5`, merged as `a150924`): deleting notifications. The PR's CI passed every step, **56 of 56**. CI on `main` then passed every step too: **56 of 56**, with no flaky tests. The Vercel production deploy completed.

**Live:** https://kims-planner-kimberlyb.vercel.app. Both migrations (`20261210010418_notifications.sql` and `20261210014535_notification_delete.sql`) were applied to the live database before their code was merged. Checked: RLS on, three policies (read, mark read, delete own), `authenticated` can select and delete but only update `read_at`, `notify_user` executable by `service_role` only, and the RSVP trigger enabled. A real RSVP notification was created and read on the live site after the merge.

---

## 1. Problem it solves

Until now the app never told you anything; you had to go and look. Slice 12 adds the notification centre that every later alert will use:

- **A bell in the top bar** on every signed-in page, with the number of unread notifications ("99+" past 99).
- **A notifications page** with the latest 50, newest first. Unread ones have a dot and bold titles; times read "Just now", "42 minutes ago", "Yesterday", then a date.
- **Open** a notification to go to the right page (it's marked read), **Mark read** one, or **Mark all as read**.
- **Delete** one with the trash button, or **Delete read** to clear every read one (after confirming; unread ones are kept).
- **First trigger:** changing a guest's RSVP creates "Amara Okafor declined" (with the event name).

## 2. User problem or business need

- **User:** "I want to know when something changes without checking every page", and "I don't want hundreds of old notifications piling up."
- **Business:** notifications bring people back. The same table and function will carry vendor replies (Slice 17), reminders (Slice 21b) and push (Slice 25), so getting the foundation right now makes those slices smaller.

## 3. Database tables involved and why they exist

### `notification_type` (new enum)
`vendor_reply`, `appointment_upcoming`, `rsvp_update`, `budget_reminder`, `task_due`, `event_reminder`: all six PRD §8 triggers, defined up front so later slices don't need enum migrations.

### `notifications` (new table)
| Column | Why |
|---|---|
| `id` | Primary key. |
| `user_id` | Who it's for; deleting the account deletes them. |
| `event_id` (nullable) | The event it's about; deleting the event deletes them. |
| `type` | One of the six types. |
| `title` | 1–200 characters. |
| `body` | Optional, up to 1000. |
| `link` | Optional; must be `/app` or `/app/…` with no spaces or backslashes, so it can never point to another site. |
| `read_at` | `null` means unread. |
| `channels_sent` | Which extra channels (email, push) it went out on; used from Slice 21b. |
| `created_at` | For ordering. |

- **Indexes:** `(user_id, created_at desc)` for the list, a partial index on unread rows for the bell's count, and one on `event_id` for the cascade.
- **RLS:** read own, update own, delete own (`user_id = auth.uid()`). No insert policy.
- **Grants:** `select` and `delete`, and `update` on `read_at` only. Clients can never insert, or change a title, link or owner.

### `notify_user(...)` (new function)
The single way to create a notification. `security definer`, empty `search_path`, executable only by `service_role` (and by other definer functions such as the trigger). Later slices call it from webhooks and the reminder job.

### `notify_rsvp_change()` and `guests_notify_rsvp_change` (new trigger)
After an update of `rsvp_status` on `guests`, only when the value actually changed, it looks up the event's owner and name and calls `notify_user`.

## 4. API endpoints involved and their purpose

No API Routes. Server Actions in `app/(app)/app/notifications/actions.ts`:

| Action | Purpose |
|---|---|
| `openNotification(id)` | Reads the link from the database row, marks it read (keeping the first read time), and redirects there if it's a safe app link, otherwise to the list. A plain form post, so it works before JavaScript loads. |
| `markNotificationRead(id)` | Sets `read_at`; errors if no row changed. |
| `markAllRead()` | Sets `read_at` on every unread one. |
| `deleteNotification(id)` | Deletes one; errors if no row was deleted. |
| `deleteReadNotifications()` | Deletes every read one; unread ones are kept. |

Each calls `requireUser()`, validates ids, and calls `revalidatePath("/app", "layout")` so the bell's count updates everywhere. The guest actions that can change an RSVP (`setRsvpStatus`, `updateGuest`) now refresh the whole app too.

Reads (`lib/notifications.ts`): `getUnreadCount()` (a head-only count; returns 0 on error so the header never breaks a page) and `getNotifications(50)`.

## 5. Files created or modified and why they are important

### Database
- `20261210010418_notifications.sql`: enum, table, RLS, grants, `notify_user`, the RSVP trigger.
- `20261210014535_notification_delete.sql`: the delete policy and grant.

### Shared logic (`packages/core/src/notifications.ts`)
- `NOTIFICATION_TYPES`, `notificationTypeLabel`.
- `isSafeAppLink`: the same rule as the database check.
- `formatUnreadCount`: "", "1"…"99", "99+".
- `formatRelativeTime(then, now, timeZone?)`: minutes and hours for today, then "Yesterday", "N days ago" and dates by **calendar day in the viewer's time zone**.

### Web app
- `lib/notifications.ts`: the two reads.
- `app/(app)/app/notifications/page.tsx` and `actions.ts`.
- `components/notifications/notification-bell.tsx`: the link, icon and badge.
- `components/notifications/notification-list.tsx`: the list, optimistic updates, delete confirmation, announcements and relative times.
- `components/app-shell/app-shell.tsx` and `app/(app)/app/layout.tsx`: the bell in the header, with the count loaded in the layout.
- `app/(app)/app/events/[eventId]/guests/actions.ts`: wider refresh after RSVP changes.

### Tests
- `packages/core/src/notifications.test.ts`, `tests/integration/notifications-rls.int.test.ts`, `e2e/notifications.spec.ts`.

## 6. Authentication flow step by step

**Every signed-in page (the bell)**
1. The layout calls `requireUser()` (signed out → `/login`).
2. `getUnreadCount()` counts unread rows as the user; RLS limits it to their own.

**An RSVP notification**
1. The owner changes an RSVP; RLS and grants allow the guest update as usual.
2. The trigger runs with definer rights, finds the event's owner, and inserts the notification for **the owner**, never for whoever is asking.
3. Clients can't call `notify_user` or the trigger function directly.

**Opening, marking read, deleting**
1. Actions call `requireUser()` and validate the id.
2. Updates and deletes run as the user; RLS turns someone else's id into "no row", which the action reports as an error.
3. Opening follows only the link stored in the row, and only if it's inside `/app`.

## 7. How the feature works from the user's perspective

1. **Change a guest's RSVP** on the Guests page. The bell shows **1** straight away.
2. **Click the bell:** "Amara Okafor declined", "Avery & Sam's Wedding", "RSVP update · Just now", with an unread dot.
3. **Click it:** you're back on Guests and the badge is gone.
4. Change two more RSVPs; on the list, **Mark read** one, then **Mark all as read**.
5. **Trash button** removes one instantly. **Delete read** asks "Delete read notifications?" and keeps unread ones.
6. With none left: "You're all caught up".

## 8. How the feature works technically

- **Creation lives in the database:** an `after update of rsvp_status` trigger with a `when (old is distinct from new)` condition, so it fires however the RSVP changes: today's pill and edit form, and tomorrow's mobile app writing directly to Supabase.
- **Bell count in the layout:** the signed-in layout loads it with the user and events. Actions that can change it call `revalidatePath("/app", "layout")`, so the header re-renders with the server action's response, without a reload.
- **Optimistic list:** `useOptimistic` with four changes (read, read all, delete, delete read); the server result is announced in a status region.
- **Times in the browser:** the first render uses the server's time in UTC; after hydration the list re-renders with the browser's clock and time zone, refreshing every minute.
- **Opening without JavaScript:** each notification is a `<form>` whose action is the bound server action, so it works before hydration.

## 9. Security considerations implemented

- **RLS on every operation**, own rows only; no insert policy at all.
- **Column-level grants:** clients can change `read_at` and delete, nothing else.
- **Server-only creation** through `notify_user`, executable only by `service_role`; definer functions with empty `search_path`.
- **No open redirects:** links must be inside `/app` (database check), are re-checked with `isSafeAppLink` before redirecting, and come from the row, never from the form.
- **Recipient chosen by the database** (the event's owner), not the caller.
- **Cascades:** deleting an account or event removes its notifications.
- **Bulk delete only touches read rows** and asks first.

## 10. Tests added

**Unit tests (`notifications.test.ts`): 9 new (core now 190)**
- Labels for every type, plus a fallback.
- `isSafeAppLink`: app paths allowed; external URLs, `//host`, `/login`, `/apps`, spaces and backslashes refused.
- `formatUnreadCount`: empty, 1, 99, 99+.
- `formatRelativeTime`: minutes and hours, "Yesterday" by calendar day (not 24 hours), dates with and without a year, the viewer's time zone (02:00 UTC is "Yesterday" in Toronto), a daylight-saving week and invalid input.

**Database integration tests (`notifications-rls.int.test.ts`, local Supabase): 7**
1. An RSVP change creates one notification for the owner, with the right title, body and link.
2. No notification when the RSVP stays the same, or other columns change.
3. Other users and signed-out visitors see nothing, and can't mark another user's read.
4. Users can mark their own read, but not change title or owner, or insert.
5. Only the server can call `notify_user`, and bad links are refused.
6. Users can delete their own, not someone else's; signed-out visitors can't delete.
7. Deleting an event deletes its notifications.

**Browser test (`notifications.spec.ts`), desktop and phone**
- The bell starts empty, is at least 44×44px; the empty page says "You're all caught up".
- Adding guests doesn't notify; changing an RSVP updates the bell without a reload.
- The list shows the unread item with event name and "Just now"; accessibility check; no sideways scrolling.
- Opening it goes to Guests and clears the badge.
- Two more changes; Mark read one; Mark all as read; it survives a reload.
- Delete one; reload; "Delete read" confirmation (accessibility check) keeps the new unread one; deleting the last shows the empty state and clears the bell.

**Local checks:**
- **PGlite:** all migrations applied, then 31 checks of the trigger, isolation, refused writes, deletes, bad links and cascades.
- **Throwaway preview pages** (deleted afterwards): screenshots, axe and tap sizes on desktop and phone, including the delete dialog and exact button names.
- Core tests, type check, lint, clean builds, and the 10 local browser tests.

## 11. Bugs encountered

1. **CI failure 1:** "removes an event's notifications with the event" failed. Users can't delete events yet (no delete policy until Slice 26), so the test's delete as the user did nothing. Because this step failed, CI skipped the build and all browser tests.
2. **CI failure 2:** the browser test clicked `button` named `/Amara Okafor declined/`, which matched both the notification and its "Mark read" button (strict mode).
3. **A real accessibility bug found by that failure:** "Mark read" with a screen-reader-only span (`Mark read<span class="sr-only">: title</span>`) was named "Mark read : title" in Chromium, with a stray space.
4. **Flaky calendar test on `main`:** axe ran before Next.js had set the page's `<title>` (`document-title`); it passed on retry.
5. **The PGlite script:** a JavaScript string with `"\x"` was a syntax error, a missing helper after copying the header, and an unused query parameter Postgres couldn't type.
6. **A build left no output once,** so the preview server couldn't start (OneDrive and `.next` again).
7. **PRs merged before checks finished,** again, including the two that failed.
8. **Feature gap found by the founder:** notifications could be read but not deleted, so they would pile up.

## 12. How the bugs were fixed

1. **The test deletes the event as the server** (`adminClient()`), as account deletion will, and first checks both notifications exist (PR #30).
2. **Anchored the selector:** `/^Unread: Amara Okafor declined/` (PR #31).
3. **Used an `aria-label`** starting with the visible text ("Mark read: Ben Carter is attending"), which satisfies WCAG 2.5.3 and gives an exact name. Checked in a real browser before pushing (PR #31).
4. **Not fixed yet;** the fix is to wait for the title before running axe (noted as a follow-up).
5. Wrote `"\\x"`, re-added the helper, and removed the unused parameter.
6. Rebuilt after a clean double delete of `.next`.
7. **No code change.** Branch protection on `main` would stop merges before CI passes.
8. **Added deleting** (PR #32): a delete policy and grant, a trash button per item, and "Delete read" with a confirmation that keeps unread ones.

## 13. Key technical decisions and why they were chosen

- **A database trigger for RSVP notifications,** not code in the action: one place, fires for every way an RSVP changes, including the mobile app's direct writes (Slice 23).
- **`notify_user` in SQL instead of a TypeScript `notify()` with the service role:** the app doesn't have the service-role key yet; the first slice that needs it (vendor replies, Slice 17) can call the same function.
- **No client inserts at all:** users can't spam themselves or anyone else; every notification comes from a trusted source.
- **Links restricted to `/app` in the database and the app:** defence in depth against open redirects.
- **Bell as a link to a page, not a dropdown:** simpler, accessible, works without JavaScript, and fine on phones.
- **Count in the layout plus app-wide revalidation:** no polling or realtime subscription yet; the count is correct after any action and on every navigation. Realtime can come with vendor replies.
- **Relative times by calendar day in the viewer's zone:** "Yesterday" should mean yesterday where you are.
- **Delete without confirming for one, confirm for "Delete read":** a single notification is a copy of information that lives elsewhere; bulk deletes are irreversible and larger.
- **Notify the owner about their own changes for now:** the trigger is ready for changes made by others (guests self-RSVPing, collaborators) without rework.

## 14. What I learned from this slice

- **A failing step hides everything after it:** one bad database test meant the browser tests never ran, so "CI failed" needs reading step by step.
- **Write tests against the real permissions:** a delete that's silently ignored by RLS looks like a cascade bug.
- **Strict selectors find real problems:** the ambiguous match led to an accessible-name bug a person would hear.
- **`sr-only` spans can change spacing in accessible names;** `aria-label` gives exact control when it starts with the visible text.
- **Triggers are the right place for "whenever X changes"** when several clients write to the same table.
- **Merging before CI finishes costs more than waiting:** this slice took three follow-up PRs.

## 15. Resume talking points

- Built an in-app notification centre (Next.js, React 19, Supabase/PostgreSQL): unread badge, list, open/mark read/mark all read, delete and bulk delete, with optimistic UI and screen-reader announcements.
- Designed server-only notification creation with a `security definer` function and a PostgreSQL trigger, RLS plus column grants so clients can only mark read or delete their own, and database-enforced in-app links to prevent open redirects.
- Wrote time-zone-aware relative time formatting (9 unit tests), 7 RLS integration tests and an end-to-end flow on desktop and mobile with axe checks; CI passed 56 of 56 browser tests.

## 16. Interview talking points

**"How are notifications created?"**
Only on the server. A `security definer` function, `notify_user`, is the single entry point, executable by the service role. The first trigger is a PostgreSQL trigger on `guests` that fires after an RSVP really changes and notifies the event's owner. The browser can't insert notifications or call the function.

**"Why a trigger rather than calling notify from the action?"**
Because RSVPs can change from several places: the guest list, the edit form, and later the mobile app writing straight to Supabase. A trigger can't be bypassed or forgotten.

**"How do you stop a notification link sending someone to a phishing site?"**
The database only accepts links starting with `/app`, without spaces or backslashes. The app re-checks before redirecting, and it reads the link from the row, not from the request.

**"How does the bell stay up to date?"**
The signed-in layout loads the unread count. Every action that can change it revalidates the `/app` layout, so the server action's response re-renders the header. Realtime updates for things like vendor replies can come later.

**"Tell me about a bug CI caught."**
The first CI failure was my own test: it deleted an event as a normal user, but users can't delete events yet, so nothing happened. That failure also skipped every browser test. The fix exposed a second failure, an ambiguous selector, and investigating that found a real accessibility bug: a button whose spoken name had a stray space.

**"What would you improve?"**
- Wait for the page title before axe in the calendar test (the flaky run).
- Realtime updates to the bell (Supabase Realtime) when other people trigger notifications.
- Automatic clean-up of old read notifications (after the reminder job exists, Slice 21b).
- Email and push delivery using `channels_sent` (Slices 21b and 25).
- Branch protection on `main`.
