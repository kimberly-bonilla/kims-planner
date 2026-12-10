# Slice 11: Calendar and dashboard Coming up (development notes)

**PRD requirements:**
- **CAL-1:** a month view and a weekly planner.
- **CAL-2:** checklist tasks with due dates appear on the calendar.
- **CAL-3:** users can add appointments (vendor consultations, dress fittings, hair appointments, deadlines and general appointments).
- **DSH-4:** the dashboard lists upcoming tasks and appointments.

**Shipped:**
- PR #27 (`16cdbd8`, merged as `ad92c64`). It was merged while its checks were still running.
- CI on `main` passed every step: the new `appointments-rls` integration test, and **54 of 54 Playwright tests** (52 before, plus the new calendar test on desktop and phone). The Vercel production deploy completed.
- The PR's own CI run failed at "Start local Supabase", before any tests ran (a CI infrastructure hiccup). The same code then passed on `main`.

**Live:** https://kims-planner-kimberlyb.vercel.app. The `calendar` migration (`20261210003112_calendar.sql`) was applied to the live database before the merge. Checked afterwards: the `appointments` table exists with RLS on, all four policies, the column grants as intended, the same-event vendor link, and 0 rows. After the merge, the calendar page redirected signed-out visitors to login as expected, and the live table had 1 appointment.

---

## 1. Problem it solves

The checklist (Slice 10) says *what* to do, but not *when* things are happening. Slice 11 adds the calendar:

- **A month view** with a script month title, a hairline grid and today circled. On phones each day shows dots, with the selected day's plans listed underneath. On laptops each day shows up to three short entries, then "+N more".
- **A week view:** seven boxes, one per day, with everything on that day.
- **Appointments:** add, edit and delete them, with a title, a type (appointment, vendor consultation, dress fitting, hair appointment or deadline), a date, an optional time (empty means all day), an optional saved vendor and notes.
- **Checklist deadlines** appear on their day as links back to the checklist.
- **Dashboard "Coming up":** the next 5 unfinished tasks and the next 5 appointments, soonest first. This replaces the "coming soon" placeholder card.
- **Calendar in the main menu,** including the phone tab bar (now six tabs).

## 2. User problem or business need

- **User:** "I have a cake tasting Thursday, a dress fitting Saturday and the venue deposit is due next week. I need to see it all in one place, next to my checklist deadlines."
- **Phones first:** couples check plans on the go, so the month view has to work at 375px with comfortable tap targets.
- **Business:** the calendar ties the free organizer together (checklist and saved vendors appear in it). Appointments with a time and time zone are also what appointment reminders (Slice 21b) will be sent from.

## 3. Database tables involved and why they exist

Everything is in `supabase/migrations/20261210003112_calendar.sql`.

### `appointment_kind` (new enum)
`appointment`, `vendor_consultation`, `dress_fitting`, `hair_appointment`, `deadline`. An enum keeps the list fixed in the database; labels live in core.

### `appointments` (new table)
| Column | Why |
|---|---|
| `id` | Primary key. |
| `event_id` | The event it belongs to; deleting the event deletes its appointments. |
| `title` | 1–120 characters. |
| `kind` | The type above; defaults to `appointment`. |
| `starts_on` (`date`) | The calendar day, between 2000 and 2100. |
| `start_time` (`time`, nullable) | The wall-clock time; `null` means all day. Seconds must be zero. |
| `time_zone` | Where the user was when they saved it (an IANA name such as `America/Toronto`); checked for length and allowed characters. |
| `notes` | Optional, up to 1000 characters. |
| `saved_vendor_id` | Optional link to one of the event's saved vendors. |
| `created_at`, `updated_at` | `updated_at` is kept current by the shared `set_updated_at` trigger. |

- **Vendor link:** a composite foreign key `(saved_vendor_id, event_id) → saved_vendors (id, event_id)`, so an appointment can only point at a vendor saved to the *same* event. `on delete set null (saved_vendor_id)` means removing the vendor from My vendors keeps the appointment and clears only the link.
- **Indexes:** `(event_id, starts_on, start_time)` for loading a month or week in order, and a partial index on `saved_vendor_id` for the foreign key.
- **RLS:** four policies (select, insert, update, delete), all through `is_event_owner(event_id)`.
- **Column grants:** clients can insert the eight user fields, and update the same fields except `event_id`, so an appointment can never be moved to another event. Ids and timestamps are never client-written. Signed-out visitors have no access.

No changes to existing tables. Tasks are read as they are.

## 4. API endpoints involved and their purpose

No API Routes. Server Actions in `app/(app)/app/events/[eventId]/calendar/actions.ts`:

| Action | Purpose |
|---|---|
| `createAppointment(eventId, prev, formData)` | Validates with `appointmentSchema`, inserts as the user. |
| `updateAppointment(eventId, appointmentId, prev, formData)` | Validates, updates as the user, and checks a row actually changed. |
| `deleteAppointment(eventId, appointmentId)` | Deletes as the user; checks a row was deleted. |

Each calls `requireUser()`, checks the ids are UUIDs, returns friendly field errors, and revalidates the event's pages (`revalidatePath(..., "layout")`) so the dashboard's Coming up updates too.

Data is read in Server Components through `lib/calendar.ts`:
- `getAppointments(eventId, from, to)`: appointments in a date range, ordered by day and time.
- `getUpcomingAppointments(eventId, serverToday)`: up to 20 from the day before the server's today (the browser then trims to its own today).

## 5. Files created or modified and why they are important

### Database
- `supabase/migrations/20261210003112_calendar.sql`: the enum, table, constraints, indexes, trigger, RLS and grants.

### Shared logic (`packages/core/src/calendar.ts`)
- **Grids:** `buildMonthGrid(year, month)` (Sunday-first weeks, 4 to 6 rows, with days from the neighbouring months), `buildWeek(date)`, `startOfWeek`, `dayOfWeek`.
- **Navigation:** `parseCalendarView` (defaults to month), `parseCalendarDate` (falls back to today on anything invalid), `shiftCalendarDate` (± one month or week), `calendarRange` (the first and last date shown).
- **Merging:** `mergeCalendarItems(tasks, appointments)` groups everything by day. Within a day: all-day appointments, then tasks, then timed appointments by time.
- **Upcoming:** `upcomingItems(today, tasks, appointments, limit = 5)`.
- **Formatting:** "June 2027", "Thursday, June 3", "Thu, Jun 3", "2:30 PM", "Jun 13 – 19, 2027".
- **Validation:** `appointmentSchema`, `appointmentToRow`, `toTimeInput`, `isValidTimeZone`, `APPOINTMENT_KINDS` and labels.

### Web app
- `app/(app)/app/events/[eventId]/calendar/page.tsx`: reads `view` and `date` from the URL, loads appointments, dated tasks in range and saved vendors, and merges them.
- `components/calendar/calendar-manager.tsx`: the header (title, Add appointment, previous/next, Today, Month/Week switch), the selected day's list, the dialogs and the screen-reader announcements.
- `components/calendar/month-view.tsx`: the month table. Each day is one link with a spoken label ("Thursday, June 3, today, 2 items").
- `components/calendar/week-view.tsx`: seven day boxes, stacked on phones and side by side on large screens.
- `components/calendar/calendar-item-chip.tsx`: a task (link to the checklist) or an appointment (button that opens the edit dialog), plus the compact one-line version used in month cells.
- `components/calendar/appointment-form.tsx`: the add/edit form, including a hidden time zone field filled from the browser.
- `components/dashboard/upcoming-list.tsx`: the Coming up card.
- `components/use-today.ts`: the shared "today in the viewer's time zone" hook, now used by the checklist and the calendar.
- Dashboard page: loads tasks and upcoming appointments; the checklist card now counts from the task list (`getTaskCounts` was removed).
- `components/app-shell/nav-items.ts` and `app-nav.tsx`: the Calendar item and icon; Event details gets a sliders icon.

### Tests
- `packages/core/src/calendar.test.ts`, `tests/integration/appointments-rls.int.test.ts`, `e2e/calendar.spec.ts`.

## 6. Authentication flow step by step

**Opening the calendar**
1. Middleware sends signed-out visitors to `/login`.
2. `getEventOr404` loads the event as the user; someone else's event is a 404.
3. Appointments, tasks and saved vendors are loaded as the user; RLS limits each to this event's owner.

**Adding, editing or deleting an appointment**
1. The action calls `requireUser()` and validates the ids and fields.
2. The write runs as the user. RLS (`is_event_owner`) and the column grants decide what's allowed, and the foreign key refuses a vendor from another event.
3. An edit or delete that changes no rows (someone else's appointment) returns an error instead of pretending to succeed.

## 7. How the feature works from the user's perspective

1. **Open Calendar** from the menu. It opens on this month, with today circled.
2. **Tap a day:** it gets a plum outline, the address changes, and the day's plans are listed underneath. A day with nothing shows "Nothing planned for this day."
3. **Add appointment:** the dialog opens on the selected day. Enter "Cake tasting", choose Vendor consultation, pick 2:30 PM and the bakery from My vendors. It appears on that day as "2:30 PM Cake tasting · Vendor consultation · Sweet Layers Bakery".
4. **Switch to Week** to see seven days side by side; the arrows move a week at a time and **Today** jumps back.
5. **Tap an appointment** to edit it (clear the time to make it all day) or delete it (after confirming).
6. **Checklist deadlines** show on their day with a box icon; tapping one opens the checklist.
7. **On the dashboard,** Coming up lists the next tasks and appointments, with links to the checklist and calendar.

## 8. How the feature works technically

- **The URL is the state:** `?view=month|week&date=YYYY-MM-DD`. Day cells and arrows are ordinary links (`scroll={false}`), so Back, reload and sharing all work, and the server renders exactly the range shown.
- **Range loading:** `calendarRange(view, date)` gives the first and last visible day (including neighbouring-month days in the month grid). Appointments are queried for that range; tasks come from the cached `getTasks` and are filtered to dated tasks in range.
- **Merging:** `mergeCalendarItems` returns `Record<date, items>`, used by both views and the day list.
- **"Today":** the server uses its UTC date for the first render; `useToday` corrects it to the browser's date after hydration, so the highlight and Coming up are right in any time zone.
- **Time zone:** the form sends `Intl.DateTimeFormat().resolvedOptions().timeZone`; invalid or empty values become `UTC`. The calendar itself only uses the date and wall-clock time.
- **Forms:** `useActionState` with the form keyed on the result, the same pattern as earlier slices; a status region announces "“Cake tasting” was added to your calendar."
- **Phones vs laptops:** the same table; CSS shows dots below `md` and compact entries from `md` up.

## 9. Security considerations implemented

- **RLS on every operation** through `is_event_owner`.
- **Column grants:** no moving appointments between events; ids and timestamps are server-set.
- **Same-event vendor links** enforced by the composite foreign key, not just the form's dropdown.
- **Database checks** back up the Zod schema: title length, date range, whole-minute times, the time zone's allowed characters, and notes length.
- **No-row writes are errors:** editing or deleting someone else's appointment reports a failure.
- **Ids validated as UUIDs** before any query; errors shown to users are generic.
- **Read-only task chips:** the calendar never writes tasks.

## 10. Tests added

**Unit tests (`packages/core/src/calendar.test.ts`): 20 new (core now 181)**
- Month grids for months starting on every weekday from 2026 to 2030, with 4, 5 and 6 rows (February 2026, June 2027, August 2026).
- Weeks across month and year boundaries, and across the daylight-saving changes on 2028-03-12 and 2028-11-05.
- `parseCalendarView`, `parseCalendarDate`, `shiftCalendarDate` (including from January 31) and `calendarRange`.
- Merge order within a day, `upcomingItems` (skips done and undated tasks and past items, limits to 5), formatting, and the schema's messages and time zone fallback.

**Database integration tests (`appointments-rls.int.test.ts`, local Supabase): 7**
1. The owner adds timed and all-day appointments, with a saved vendor.
2. The owner edits and deletes.
3. Other users and signed-out visitors see nothing.
4. Another user can't add, edit or delete.
5. Vendors from another event are refused, and appointments can't move events.
6. Invalid values are refused by the database.
7. Removing the saved vendor keeps the appointment and clears the link.

**Browser test (`e2e/calendar.spec.ts`), on desktop and phone**
- Dashboard Coming up shows starter tasks and "No appointments yet."
- Calendar opens from the menu on this month with today marked; accessibility check.
- Add: a blank title shows "Enter a title."; adding a timed vendor consultation works; accessibility check on the dialog.
- Month view: the day says "1 item", the day list shows it, cells are at least 44px, no sideways scrolling.
- A checklist deadline links to the checklist; clicking a day updates the URL.
- Week view: seven days, the appointment on its day, Next/Previous week update the URL; accessibility check.
- Edit to all day and rename; the dashboard lists it; delete after confirming.

**Local checks:**
- **PGlite (Postgres 17 in Node):** all 11 migrations applied, then 21 checks of the table, grants, RLS and foreign key as two users, all passing.
- **A throwaway preview page (deleted afterwards)** with sample data: screenshots of the month view, week view and add dialog on desktop and phone, axe, sideways-scroll and tap-size checks. All six phone tabs measured 69×64px with no clipped labels.
- Core tests, type check, lint, clean build, and the 10 local browser tests (the account-based ones run in CI).

## 11. Bugs encountered

1. **`date_trunc('minute', start_time)` isn't valid on a `time` column,** so the first version of the "whole minutes" check failed to apply.
2. **Accessibility failure on laptops (`label-content-name-mismatch`):** each month-day link had an `aria-label` ("Thursday, June 3, 1 item") that didn't include its visible text (the chips inside it).
3. **The selected day hid its appointments:** the selected cell was filled with Chablis, the same colour as appointment chips, so they disappeared into the background.
4. **Long titles broke mid-word in narrow week columns** ("photographe / r").
5. **A stale type error after deleting the preview page:** `.next/types` still referenced it until the next build.
6. **The plan's `starts_at timestamptz` would show the wrong day** for anyone viewing from a different time zone than the server or the person who saved it.
7. **PR #27 was merged while its checks were still running,** and that PR run failed while starting the local Supabase stack in CI (not in our code).

## 12. How the bugs were fixed

1. **Used `extract(second from start_time) = 0`** instead.
2. **Removed the `aria-label`** and put the full description inside the link as screen-reader-only text, with the visible number, dots and chips marked `aria-hidden`. The link's name now contains its content. The e2e test checks the accessible name instead of the attribute.
3. **The selected day now gets an ivory background and a plum outline** instead of a fill.
4. **Added `hyphens-auto`** so long words break with a hyphen.
5. **Rebuilt,** then type-checked again.
6. **Stored a date plus optional wall-clock time plus the saving time zone** (see decisions).
7. **No code change.** The same commit passed on `main`, confirming the failure was infrastructure. Branch protection would prevent merging before checks finish; a retry step for starting Supabase would reduce these hiccups.

## 13. Key technical decisions and why they were chosen

- **Date + time + time zone instead of `timestamptz`:** a "2:30 PM fitting on June 3" is a local event, not an instant. Storing what the user typed means every viewer and the server agree on the day, all-day items are simply "no time", and it matches task due dates. The time zone is kept so reminders can still work out the exact moment.
- **URL-driven views:** reload, Back and sharing work, and the server loads only the visible range.
- **The day cell is the link; month entries are display-only:** one large tap target per day instead of tiny nested buttons, which also avoids interactive elements inside links. Editing happens from the day list or week view.
- **Tasks are read-only on the calendar:** one place to edit tasks (the checklist), and no surprises from two editors.
- **Fixed in-day order:** all-day first, then tasks, then by time, the same in every view.
- **Sunday-first weeks:** the most common layout for North American users; easy to make a setting later.
- **Coming up filtered in the browser:** the server sends slightly more than needed, and the browser picks from the viewer's own today.
- **A shared `useToday` hook:** the checklist and calendar had the same logic; now there's one copy.
- **Six phone tabs:** Calendar is used often enough to earn a tab; measured at 375px before keeping it.

## 14. What I learned from this slice

- **Not every time is an instant:** appointments people type in are local wall-clock times; converting them to UTC too early creates off-by-one-day bugs.
- **Accessible names should include visible text:** an `aria-label` that replaces the content fails WCAG's "label in name" rule; screen-reader-only text alongside the content is often better.
- **Check colours against what sits on them,** not just against the page background.
- **Calendar maths needs exhaustive tests:** looping over every month start for five years is cheap and catches edge cases.
- **Composite foreign keys enforce relationships RLS can't easily express,** like "same event".

## 15. Resume talking points

- Built month and week calendar views (Next.js, React 19, Tailwind) with URL-driven navigation, appointment management and checklist deadlines, accessible and usable at 375px.
- Modelled appointments as local date and time plus time zone to avoid time zone day-shift bugs, with PostgreSQL RLS, column grants and a composite foreign key restricting vendor links to the same event.
- Wrote 20 unit tests for calendar logic (month grids for every weekday start, daylight saving), 7 RLS integration tests and an end-to-end flow on desktop and mobile with axe accessibility checks; CI passed 54 of 54 browser tests.

## 16. Interview talking points

**"How do you store appointment times?"**
As a `date`, an optional `time` and the IANA time zone the user was in. A fitting at 2:30 PM on June 3 should show on June 3 at 2:30 PM for everyone, so I store what they meant rather than converting to an instant. When reminders arrive, the time zone lets the server compute the actual moment.

**"Why not just use `timestamptz`?"**
Because the calendar groups by day. With an instant, the day depends on the viewer's time zone, and all-day events need a fake midnight. It's the classic off-by-one-day bug.

**"How does navigation work?"**
The view and date are in the URL. Day cells and arrows are links, the server computes the visible range, loads only that, and merges tasks and appointments by day in shared, unit-tested code.

**"How did you make the month view accessible?"**
It's a real table with weekday headers. Each day is one link whose accessible name is a full sentence ("Thursday, June 3, today, 2 items"), with the visual details hidden from screen readers. Changes are announced in a status region, and axe runs in the e2e tests on both screen sizes.

**"How do you stop users linking someone else's vendor?"**
RLS checks event ownership, and a composite foreign key on `(saved_vendor_id, event_id)` means the vendor must be saved to the same event. Deleting the vendor clears only that column.

**"What would you improve?"**
- Week start as a user setting (Monday-first).
- Drag appointments to another day.
- Show the vendor's contact details in the appointment dialog.
- Appointment reminders (Slice 21b), using the stored time zone.
- Branch protection on `main`, so PRs can't be merged before CI passes.
