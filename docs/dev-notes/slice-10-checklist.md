# Slice 10: Editable checklist (development notes)

**PRD requirements:**
- **CHK-1:** every event starts with the default wedding checklist, whatever the event type.
- **CHK-2:** tasks can be checked off, and progress is visible.
- **CHK-3:** everything is editable: add, rename, re-date (or clear the date) and delete.

**Shipped:**
- PR #25 (`c7f8f1f`, merged as `e060438`). It was merged while its checks were still running, but they passed.
- CI passed every step on both the PR and `main`: the new `tasks-rls` integration test, and **52 of 52 Playwright tests** (50 before, plus the new checklist test on desktop and phone). The Vercel production deploy completed.

**Live:** https://kims-planner-kimberlyb.vercel.app. The `checklist` migration is applied on the live database: the `tasks` table with RLS on and all four policies, `events.checklist_seeded_at`, and `seed_starter_tasks()`. When checked, one of the two live events already had its 30 starter tasks with 1 done, and the dashboard card and checklist page showed "1 of 30".

---

## 1. Problem it solves

Until now the app tracked who's coming, what it costs and which vendors are booked, but not **what still needs doing**. Slice 10 adds the checklist:

- **Every event starts with 30 tasks** ("Book the venue", "Send invitations", "Pack for the big day", …), each with a due date counted back from the event date.
- **Tick tasks off** and watch a progress bar fill up ("3 of 30 tasks done").
- **Filter** by All, To do or Done.
- **Make it yours:** rename, change or clear due dates, delete, and add your own tasks.
- **Overdue tasks** get a small "Overdue" note.
- **Dashboard:** a new Checklist card shows progress.

## 2. User problem or business need

- **User:** "I don't know what I'm supposed to be doing 9 months before the wedding. Give me a list I can work through, and let me change it to fit my party."
- **Birthday or baby shower planners:** the PRD deliberately gives everyone the wedding list (CHK-1). It's a good starting point, and every item is editable, so "Shop for the wedding dress" becomes "Shop for the birthday girl dress".
- **Business:** a ready-made plan makes the app useful from the first minute, before any guests or vendors are added. Due dates also feed later slices: the calendar (Slice 11) shows them, and task reminders (Slice 21b) are sent from them.

## 3. Database tables involved and why they exist

Everything is in `supabase/migrations/20261208224044_checklist.sql`.

### `tasks` (new table)

| Column | Why |
| --- | --- |
| `id uuid` | Primary key. |
| `event_id uuid` → `events` **on delete cascade** | Tasks belong to an event and go with it. |
| `title text` (1 to 200 characters) | The task. |
| `due_date date` (optional, 2000 to 2100) | Calendar date, not a timestamp, so time zones can't shift it. Empty means "no date". |
| `done boolean default false` | Checked off or not. |
| `source text` (`starter` or `custom`) | Where the task came from. Clients can't set it: tasks they add are always `custom`. |
| `sort_order integer` | Keeps the starter list in its intended order when several tasks share a due date. |
| `created_at`, `updated_at` | `updated_at` is kept current by the existing `set_updated_at` trigger. |

- **Index** on `(event_id, due_date)`: loading a checklist, and later the calendar's "tasks this month".
- **RLS:** four policies (select, insert, update, delete), all through `is_event_owner(event_id)`, the same as guests and budget.
- **Column grants:** insert `(event_id, title, due_date, done)`; update `(title, due_date, done)`. A task can't move to another event, and clients can't change `source` or `sort_order`.

### `events.checklist_seeded_at` (new column)

When the starter list was added. **Deleting every task mustn't bring the list back**, so "the event has no tasks" can't be the signal for "add the starter list". Clients can read the column but not change it.

### `seed_starter_tasks(target_event_id, starter_tasks jsonb)` (new function)

Adds the starter list to an event, **once**:
1. **Checks ownership** with `is_event_owner`. Someone else's or a missing event raises "not found" (`P0002`).
2. **Checks the list** is a JSON array of 1 to 100 items (`22023`).
3. **Locks the event row** (`select … for update`) and returns 0 if `checklist_seeded_at` is already set. Two page loads at the same moment can't both add the list.
4. **Inserts the tasks** with `source = 'starter'`. The table's own check constraints validate every title and date.
5. **Sets `checklist_seeded_at`** and returns how many tasks were added.

It's `security definer` because it sets a column and a `source` value that clients can't write. It checks ownership itself and uses an empty `search_path`, the same pattern as Slice 9's `confirm_saved_vendor`. `anon` can't execute it.

## 4. API endpoints involved and their purpose

Server Actions in `app/(app)/app/events/[eventId]/checklist/actions.ts`:

| Action | Purpose |
| --- | --- |
| `addTask(eventId, prev, formData)` | Validates title and optional due date with `taskSchema`, inserts a custom task. |
| `updateTask(eventId, taskId, prev, formData)` | Renames and re-dates a task (an empty date clears it). |
| `toggleTask(eventId, taskId, done)` | Checks a task off or back on. |
| `deleteTask(eventId, taskId)` | Deletes a task. |

All four call `requireUser()`, check the ids are UUIDs, filter by both `id` and `event_id`, and rely on RLS for ownership. Each refreshes the event's pages, so the dashboard card updates too.

**Changed:** `createEvent` (in `app/(app)/app/events/actions.ts`) now calls `addStarterTasks` right after inserting the event.

**Data helpers (`lib/tasks.ts`):**
- `addStarterTasks(eventId, eventDate)`: builds the list with `buildStarterTasks` and calls the RPC. A failure is logged, not shown, because the next page load tries again.
- `getTasks(eventId)`: makes sure the event has its starter list, then loads its tasks in checklist order.
- `getTaskCounts(eventId)`: the same check, then just the `done` column, for the dashboard.

## 5. Files created or modified and why they are important

### Database
- **`supabase/migrations/20261208224044_checklist.sql`:** the `tasks` table, RLS, grants, `events.checklist_seeded_at` and `seed_starter_tasks()`.

### Shared logic (`packages/core/src/checklist.ts`)
- **`STARTER_TASKS`:** the 30 tasks, each with an offset such as "12 months before" or "3 weeks after".
- **`addMonths`, `addDays`, `starterDueDate`, `buildStarterTasks`:** calendar-date maths.
- **`taskSchema`, `taskToRow`:** validation shared by add and edit.
- **`sortTasks`, `isOverdue`, `TASK_FILTERS`, `parseTaskFilter`, `filterTasks`, `countTasks`, `formatDueDate`:** everything the page shows.
- **`checklist.test.ts`:** 20 unit tests (core now has 161).

### Web app
- **`lib/tasks.ts`:** loading and seeding (see section 4).
- **`lib/events.ts`:** `EventRow` now includes `checklist_seeded_at`.
- **`app/(app)/app/events/[eventId]/checklist/page.tsx` and `actions.ts`:** the page and its actions.
- **`components/checklist/checklist-manager.tsx`:** the whole checklist, including each row (`ChecklistItem`), optimistic ticks, the "today" date, inline editing and the delete dialog.
- **`components/checklist/task-form.tsx`:** one form for adding (top of the page) and editing (in place).
- **`components/checklist/progress-bar.tsx`** and **`task-filters.tsx`:** progress and the All / To do / Done links.
- **`components/app-shell/nav-items.ts`** and **`app-nav.tsx`:** the Checklist link and icon. Event details is now desktop-only in the phone tab bar.
- **`app/(app)/app/events/[eventId]/page.tsx`:** the dashboard's Checklist card.

### Tests
- **`tests/integration/tasks-rls.int.test.ts`:** 7 database tests.
- **`e2e/checklist.spec.ts`:** the full checklist flow on desktop and phone.

## 6. Authentication flow step by step

**Opening the checklist**
1. Middleware sends signed-out visitors to `/login`.
2. `getEventOr404` loads the event **as the user**. RLS returns nothing for someone else's event, which becomes a 404.
3. If `checklist_seeded_at` is empty, `seed_starter_tasks` runs. Inside, it checks `is_event_owner` for `auth.uid()` again before writing anything.
4. Tasks are loaded as the user; the RLS select policy limits them to this event's owner.

**Ticking, adding, editing or deleting**
1. The action calls `requireUser()` and checks the ids.
2. The write runs as the user. RLS (`is_event_owner`) and the column grants decide what's allowed. A write to someone else's task changes no rows, so the action reports an error.

## 7. How the feature works from the user's perspective

1. **Create an event**, any type. The dashboard has a new **Checklist** card: "0 of 30, tasks done, 30 to go".
2. **Open Checklist** from the menu (side bar on laptops, bottom bar on phones).
3. **The list** runs from "Set your overall budget" (12 months before) to "Send thank-you cards" (3 weeks after). Each task shows "Due Jun 15, 2027"; tasks already past their date also say **Overdue**.
4. **Tick a task:** it's crossed out, the bar moves and "3 of 30 tasks done" updates straight away. It stays ticked after a reload.
5. **Filter** with **All (30)**, **To do (27)** or **Done (3)**. The choice is saved in the page address.
6. **Add a task** at the top: a title and an optional due date.
7. **Edit a task** with its pencil button: the row turns into a small form to rename it, change or clear the date, or **Delete task** (after a confirmation).
8. **Tasks without a date** sit at the end of the list.

## 8. How the feature works technically

- **The starter list lives in code, not a table.** `STARTER_TASKS` in core is easy to read and change, and the future mobile app shares it. Each task has an offset, not a date; `buildStarterTasks(eventDate)` turns those into dates when the list is added.
- **Seeding once, with two entry points:**
  - **New events:** `createEvent` adds the list straight after inserting the event.
  - **Events from before this slice:** the list is added the first time their checklist or dashboard loads (`getTasks` / `getTaskCounts`).
  - **Both call the same function,** which only ever adds the list once. If `createEvent`'s call fails, the first page load fixes it.
  - **No copy of the list in the migration:** the plan suggested backfilling old events in SQL, which would have meant a second list to keep in sync.
- **React `cache()`** makes the "has it been seeded?" check run at most once per request, even though the dashboard and the checklist both ask.
- **Calendar-date maths:**
  - Due dates are `YYYY-MM-DD` strings, calculated in UTC with `Date.UTC`, so daylight saving can't move a day.
  - **Month ends snap:** "1 month before March 31" is February 28 (or 29 in a leap year).
- **Order:** by due date, undated tasks last, then starter order, then oldest first. Done tasks stay where they are, crossed out, so the list doesn't jump around while you tick.
- **"Overdue" uses the viewer's date,** like the countdown. The server renders with its UTC date, and the browser switches to the local date straight after loading (`useToday`).
- **Optimistic ticks:** `useOptimistic` updates the box, bar and counts instantly. If the save fails, the tick rolls back and an error appears.
- **Filters are links (`?show=todo`):** a reload keeps the filter and Back works. Unknown values fall back to All.
- **One form for add and edit** (`TaskForm`), keyed on the action result so it resets after a successful add and keeps what was typed after an error.
- **Phone navigation:** the bottom bar holds five items. Checklist took Event details' place there. Event details stays in the laptop side bar and behind the dashboard's "Edit event details" button.

## 9. Security considerations implemented

| Risk | What we did |
| --- | --- |
| Seeing or changing another user's tasks | RLS on all four operations through `is_event_owner`. Tested: reads return nothing, and inserts, updates and deletes change nothing. |
| Seeding someone else's event | The function checks ownership first (`P0002`). Tested. |
| Adding the starter list twice, or bringing it back after deleting everything | `checklist_seeded_at` with a row lock. Tested: a second call adds 0, and so does a call after deleting every task. |
| Faking a "starter" task, reordering, or moving a task to another event | No grants on `source`, `sort_order` or `event_id` updates. Tested (`42501`). |
| Resetting the seeded flag | No update grant on `events.checklist_seeded_at`. Tested. |
| Bad data | Check constraints (title 1 to 200, dates 2000 to 2100), plus the same rules in `taskSchema` with friendly messages. A bad starter list is rejected as a whole, leaving nothing half-added. Tested. |
| `security definer` misuse | Ownership check first, empty `search_path`, fully qualified names, only that event's rows; `anon` can't execute it. |
| Accessibility | Each checkbox is labelled by its task title; 44px tap targets; progress has `role="progressbar"` with a text value; ticks and changes are announced; axe passes on the list, the edit form and the dashboard. |

## 10. Tests added

**Unit tests (`packages/core/src/checklist.test.ts`): 20 new**
- `addMonths` across years, month-end snapping (including leap years) and invalid dates.
- `addDays` across months, years and leap days, and on daylight-saving change dates.
- The starter list: about 30 unique titles, includes the wedding dress, due dates count back correctly, rows are in due-date order, and only the thank-you cards fall after the event.
- `taskSchema`: trimming, optional dates, and friendly messages for a blank title, an impossible date, a too-long title and a date past 2100.
- `sortTasks`, `isOverdue` (due today isn't overdue), filters, `parseTaskFilter`, `countTasks` (rounded down, so 100% means finished) and `formatDueDate`.

**Database integration tests (`tasks-rls.int.test.ts`, local Supabase): 7**
1. The starter list is added once, even to a birthday party, as `starter` tasks with due dates.
2. The owner can rename, re-date, tick, add and delete tasks; added tasks are `custom`.
3. Other users and signed-out visitors see nothing.
4. Another user can't seed, add, edit or delete.
5. Clients can't set `source`, `sort_order`, `event_id` or `checklist_seeded_at`.
6. Bad starter lists and invalid tasks are refused, and nothing is left half-added.
7. Deleting every task doesn't bring the starter list back.

**Browser test (`e2e/checklist.spec.ts`), on desktop and phone**
- Sign up, create a **birthday party** two months away; the dashboard card shows "0 of 30".
- Open Checklist from the menu: 30 tasks; "Book the venue" is overdue and "Pack for the big day" isn't; no sideways scrolling; accessibility check.
- Rename "Shop for the wedding dress" to "Shop for the birthday girl dress" and clear its date; it moves to the end. Accessibility check on the edit form.
- Tick "Book the venue": "1 of 30" at once, and after a reload; the progress bar value matches; it's no longer overdue.
- Filters: Done shows 1, To do shows 29, All goes back; the address changes each time.
- Add: a blank title shows "Enter a task."; adding "Order balloons" works and empties the form.
- Delete it after confirming; the dashboard then shows "1 of 30"; accessibility check.

**Local checks:**
- **PGlite (Postgres 17 in Node), in a scratch folder:** all 10 migrations applied, then 25 checks of the table, grants, RLS and seed function as two users, all passing.
- **A throwaway preview page (deleted afterwards)** with sample tasks: screenshots on desktop and phone, including the edit form, plus axe and a sideways-scroll check.
- Core tests (161), build, type check, lint, and the 10 local browser tests.

## 11. Bugs encountered

1. **The plan's approach needed two copies of the list:** "`createEvent` inserts the starter tasks in the same transaction" plus "a backfill migration" meant the list in TypeScript *and* SQL, which would drift apart.
2. **"No tasks" doesn't mean "never seeded":** the first idea was to add the list whenever an event had no tasks, which would bring it back after a user deleted everything.
3. **No room in the phone tab bar:** it already had five items (Home, Guests, Budget, Vendors, Event details).
4. **A TypeScript error in the integration test:** an array of differently shaped objects (`{ title }` and `{ title, due_date }`) was inferred as a union that `insert()` wouldn't accept.
5. **The browser test would have matched two fields:** while editing a task, both the add form and the edit form have a "Due date (optional)" field, so Playwright's strict mode would have failed.
6. **Tooling:** the PGlite script I copied from Slice 9's check was cut off in the middle of a helper function (syntax error). On Windows, the `.next` build folder in OneDrive also had to be fully cleared before builds again, and port 3000 was taken by another server, so local tests ran on port 3100.
7. **PR #25 was merged while its checks were still running** (they then passed).

## 12. How the bugs were fixed

1. **A seed-once function:** the list stays in core; the app sends it to `seed_starter_tasks`. Old events are seeded on their first visit, so no SQL copy is needed.
2. **Added `events.checklist_seeded_at`:** the function sets it and refuses to seed again, whatever the task count.
3. **Event details became desktop-only on phones,** still reachable from the dashboard button. Checklist took its tab.
4. **Typed the array as `Record<string, unknown>[]`,** the same as the guests test.
5. **Scoped the edit fields to the task list** (`page.getByRole("list", { name: "Tasks" }).getByLabel(…)`).
6. **Fixed the copied helper,** cleared `.next` with two `Remove-Item` passes, and used a temporary Playwright config on port 3100 (deleted afterwards).
7. **No code change.** Branch protection would prevent this.

## 13. Key technical decisions and why they were chosen

- **The starter list in core, not a table:** easy to change in one place, shared with mobile later, and testable. Only new events pick up changes, which is what you'd expect.
- **Seed once, flag on the event:** safe to call from several places, safe under concurrent page loads, and it respects users who delete tasks.
- **Lazy seeding for old events instead of a backfill migration:** one copy of the list, and old events get exactly what new ones do.
- **`security definer` for seeding only:** everyday edits go through normal RLS and grants; only the one-off seed needs to write `source` and the flag.
- **Calendar dates, not timestamps:** a due date is a day, not a moment; this matches the countdown (Slice 3).
- **Month-end snapping:** "1 month before March 31" shouldn't land in March.
- **Done tasks stay in place:** the list doesn't jump while you tick; the Done filter is there to hide them.
- **Overdue is a quiet note, not a red banner:** a new event two months away would otherwise look alarming, with a dozen "12 months before" tasks overdue on day one.
- **Inline editing instead of a dialog:** a checklist is edited one row at a time, and on phones it keeps you in place in a long list.
- **Filters in the URL:** consistent with the vendor directory; reload and Back behave.

## 14. What I learned from this slice

- **"Has this happened?" deserves its own flag:** inferring it from other data (no tasks) breaks as soon as users delete things.
- **Locking a row makes "only once" safe:** `select … for update` serialises two requests that both think they're first.
- **Lazy migration of data can beat a backfill:** when the data comes from application code, filling it in on first use avoids keeping two copies of the same list.
- **Date maths needs rules for the edge cases:** month ends and leap years need a decision, not just a library call.
- **Small screens force choices:** a five-slot tab bar meant deciding which page is reached a different way on phones.
- **Strict test selectors catch ambiguity early:** two fields with the same label is a hint the test needs to say *which* one.

## 15. Resume talking points

- Built an editable event checklist (Next.js, React 19, Supabase/PostgreSQL) that seeds 30 date-relative tasks per event, with optimistic updates, URL-based filters and progress tracking.
- Designed an idempotent, concurrency-safe seeding function (`security definer`, row lock, seeded-at flag) and seeded existing records on first use instead of duplicating data in a migration.
- Wrote time-zone-safe calendar-date utilities (month-end snapping, leap years, daylight saving) with 20 unit tests.
- Verified 25 database behaviours locally in PGlite (Postgres in WebAssembly), plus 7 integration tests and an end-to-end flow on desktop and mobile; CI passed 52 of 52 browser tests.

## 16. Interview talking points

**"How does every event get the starter checklist?"**
The list lives in shared TypeScript as offsets ("12 months before"). When an event is created, the server turns those into dates and calls a PostgreSQL function, `seed_starter_tasks`, which inserts them and sets `checklist_seeded_at` on the event. Events created before the feature existed are seeded the first time their checklist or dashboard loads. The function only ever seeds once, so both paths are safe.

**"What if two requests try to seed at the same time?"**
The function locks the event row with `select … for update` before checking the flag. The second request waits, then sees the flag set and returns 0. An integration test also checks a second call adds nothing.

**"Why not just add the list whenever an event has no tasks?"**
Because a user who deletes every task would get all 30 back. A dedicated `checklist_seeded_at` column records that seeding happened, independent of what the user did afterwards.

**"How do you work out due dates?"**
On calendar dates (`YYYY-MM-DD`) in UTC, never local timestamps, so daylight saving can't shift a day. Months snap to the last day when needed: one month before March 31 is February 28, or 29 in a leap year. "Overdue" compares against today in the viewer's own time zone, computed in the browser.

**"Why `security definer` here?"**
Only seeding needs it: it sets `source = 'starter'` and the seeded flag, which clients can't write. It checks the caller owns the event first, has an empty `search_path`, and touches only that event. Normal edits go through RLS and column grants as the user.

**"What would you improve?"**
- Shift starter due dates when the event date changes. Today, moving the event leaves existing due dates where they were.
- Show due tasks on the calendar and in "Coming up" (Slice 11).
- Let users reorder tasks by dragging.
- Branch protection on `main`, so PRs can't be merged before CI passes.
