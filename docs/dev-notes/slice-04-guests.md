# Slice 4: Guest list and RSVP tracking (development notes)

**PRD requirements:**
- **GST-1:** add, edit and delete guests.
- **GST-2:** five fields only: name, email, phone, RSVP status, notes.
- **GST-3:** RSVP is Attending, Declined or Pending; new guests default to Pending.
- **GST-4:** the list shows counts per status, in the style of the Ivory & Bloom reference.
- **DSH-2:** the dashboard shows the guest count and an RSVP summary.

**Shipped:** PR #9 (`4f72145`, merged as `1bc596f`). Its checks were green **before** merging: 26 of 26 Playwright tests, none skipped.
**Live:** https://kims-planner-kimberlyb.vercel.app

---

## 1. Problem it solves

"Managing guests and tracking RSVPs" is the first item in the PRD's list of user problems. Before this slice, people would keep guests in a spreadsheet or notes app and recount by hand every time someone replied. Slice 4 gives each event a **guest list** with:

- **Contact details and notes per guest,** for example "Vegetarian" or "Bringing a plus-one".
- **One-click RSVP changes,** made with a pill in the list.
- **Live totals** of Invited, Attending, Declined and Pending.
- **Search,** for finding someone fast in a list of hundreds.
- **A dashboard summary,** so the event's home page shows where RSVPs stand.

## 2. User problem or business need

- **User:** "Aunt Rosa just said yes. I want to mark her Attending in two seconds and know how many people are coming, without counting rows."
- **Business:** the guest list is a core free feature. The PRD's goal is that the free plan is "genuinely useful", so people choose Premium for vendor outreach, not because the basics are limited. A polished guest list is also the screen people return to most during planning.
- **Trust:** this is the first slice that stores **other people's** personal data (guest emails and phone numbers). Isolation and validation have to be airtight (NFR-3, NFR-4).
- **Scale:** NFR-2 asks for lists of "a few hundred rows" to load without noticeable delay.

## 3. Database tables involved and why they exist

Everything is in `supabase/migrations/20261203020545_guests.sql`.

### `public.is_event_owner(target_event_id uuid) → boolean` (new function)
- **What it does:** returns true when the signed-in user owns that event.
- **Why it exists:** guests, budget lines, tasks and appointments all belong to an *event*, not directly to a user. Instead of repeating an ownership subquery in every policy, every child table calls this one function.
- **How it's protected:**
  - It's `security definer` (it reads `events` regardless of the caller's own policies).
  - It has `set search_path = ''`, so it can't be hijacked through the search path.
  - Signed-out visitors can't run it; only signed-in users can.

### `rsvp_status` (new enum)
`attending | declined | pending`. An invalid status can't be stored at all.

### `public.guests` (new table)

| Column | Rule | Why |
| --- | --- | --- |
| `id` | uuid, generated | Unguessable id. |
| `event_id` | references `events`, **on delete cascade** | Each guest belongs to one event. Deleting the event (or the account, which deletes the event) deletes its guests: no orphaned personal data. |
| `name` | 1 to 100 characters, required | The only required field. |
| `email` | optional, ≤ 254 characters, basic `x@y.z` pattern | A database-level sanity check (the app validates more strictly). |
| `phone` | optional, 1 to 40 characters | Formats vary internationally, so the app validates; the database caps length. |
| `rsvp_status` | enum, **default `pending`** | GST-3. |
| `notes` | optional, ≤ 1,000 characters | Diet, plus-ones, anything. |
| `created_at`, `updated_at` | timestamps | `updated_at` maintained by the reused trigger. |

- **Index `(event_id, name)`:** the only query is "this event's guests", and name is the natural order.
- **RLS policies:** select, insert, update and delete, each `using/with check (is_event_owner(event_id))`.
- **Column grants:**
  - Insert is allowed on the five fields plus `event_id`.
  - Update is allowed **only on the five fields**, so a guest can't be moved to another event.
  - `id` and the timestamps are never written by the client.

## 4. API endpoints involved and their purpose

All in-app changes are **Server Actions** in `app/(app)/app/events/[eventId]/guests/actions.ts`. Each one:
1. calls `requireUser()`;
2. checks that the IDs are UUIDs;
3. validates the input with Zod;
4. writes as the user, so RLS applies;
5. calls `revalidatePath(\`/app/events/${eventId}\`, "layout")`, which refreshes both the guest page and the dashboard.

| Action | Purpose |
| --- | --- |
| `addGuest(eventId, prev, formData)` | Validates with `guestSchema` and inserts. Returns "Amara Okafor was added." |
| `updateGuest(eventId, guestId, prev, formData)` | Validates and updates `.eq("id").eq("event_id")`. No row back means not yours, so a generic error. |
| `setRsvpStatus(eventId, guestId, status)` | Checks the status is one of the three, then updates only `rsvp_status`. Called by the pill. Returns `{ ok }`. |
| `deleteGuest(eventId, guestId)` | Deletes and checks that a row actually came back. |

**Server-only data helpers** (`lib/guests.ts`):
- **`getGuests(eventId)`:** the five fields plus `id`, sorted by name in JavaScript (see section 13).
- **`getRsvpCounts(eventId)`:** fetches **only** the `rsvp_status` column, for the dashboard.

Both are wrapped in React `cache()`.

## 5. Files created or modified and why they are important

### Database
- **`supabase/migrations/20261203020545_guests.sql`:** `is_event_owner`, the enum, the table, policies, grants and checks.

### Shared logic (`packages/core/src`)
- **`guests.ts`:**
  - `RSVP_STATUSES` and `rsvpLabel`.
  - `guestSchema` (trims text, lowercases email, accepts international phone formats with at least 7 digits, an empty RSVP becomes Pending, 1,000-character notes).
  - `countRsvps`.
  - `filterGuests` (case- and accent-insensitive search over name and email).
  - `sortGuestsByName` (`Intl.Collator`).
  - `guestToRow` and `guestToFormValues`.
- **`guests.test.ts`:** 18 unit tests.

### Web app
- **`app/(app)/app/events/[eventId]/guests/page.tsx`:** the "Guest list & RSVPs" page (loads the event, then its guests).
- **`.../guests/actions.ts`:** the four Server Actions.
- **`lib/guests.ts`:** `getGuests` and `getRsvpCounts`.
- **`components/guests/guest-manager.tsx`:** the main client component: totals, search, table, optimistic RSVP changes, dialogs, and screen-reader announcements.
- **`components/guests/rsvp-pill.tsx`:** the RSVP pill, a native `<select>` styled like the Ivory & Bloom chips.
- **`components/guests/rsvp-totals.tsx`:** the four totals as a `<dl>`.
- **`components/guests/guest-form.tsx`:** the add and edit form, with **Delete guest** in edit mode.
- **`components/ui/dialog.tsx` (new, reusable):** a modal built on the native `<dialog>`.
- **`components/ui/confirm-delete-dialog.tsx` (new, reusable):** "Are you sure?" for destructive actions.
- **`components/ui/textarea.tsx` and `TextareaField` in `components/forms/field.tsx`:** a notes field with the same accessibility wiring as other fields.
- **`app/(app)/app/events/[eventId]/page.tsx` (modified):** the Guests & RSVPs card shows real counts, or "Add your first guest".
- **`components/app-shell/nav-items.ts` and `app-nav.tsx` (modified):** a "Guests" nav item and icon.
- **`components/app-shell/app-shell.tsx` (modified):** `min-w-0` on `<main>`, the phone-overflow fix for every page.
- **`components/dashboard/*` (modified):** `lining-nums` so numbers read correctly.

### Tests
- **`tests/integration/guests-rls.int.test.ts`:** 8 database tests.
- **`e2e/guests.spec.ts`:** the full guest flow and the 300-guest load test.

## 6. Authentication flow step by step

No new login logic. Here's how auth applies to guest operations.

**Opening `/app/events/<id>/guests`**
1. **Middleware** verifies and refreshes the session cookie (`getClaims()`). Signed out means `/login?next=…`.
2. **The layout** runs `requireUser()` (authoritative `getUser()`).
3. **The page** runs `getEventOr404(id)`. RLS on `events` means another user's event is a 404.
4. `getGuests(event.id)` queries `guests` as the user. Postgres evaluates `is_event_owner(event_id)` for each row, so only the owner's guests come back.

**Changing an RSVP**
1. The pill's `onChange` runs `startTransition`: it applies the change **optimistically** (instantly in the UI), then calls the `setRsvpStatus` Server Action.
2. The action calls `requireUser()`, validates the IDs and status, then runs `update ... where id = ? and event_id = ?` as the user.
3. RLS `using` and `with check` (`is_event_owner`) and the column grant (only `rsvp_status` is being written) all have to pass.
4. **Success:** revalidate, and the server data replaces the optimistic value. **Failure:** React discards the optimistic value (the pill snaps back) and an error message appears.

**Add, edit and delete** follow the same path: Server Action → `requireUser` → Zod → write as the user → RLS → revalidate.

## 7. How the feature works from the user's perspective

1. **Dashboard:** the Guests & RSVPs card says "Add your first guest" (a link), or once there are guests: **"12 guests"** with "8 attending · 1 declined · 3 pending".
2. **Guests page** (nav → Guests):
   - "Guest list & RSVPs".
   - Four totals: **Invited**, **Attending**, **Declined**, **Pending**.
   - A search box and an **Add guest** button.
   - Before any guests: "Who's coming? Add your first guest to start tracking RSVPs."
3. **Add guest** opens a dialog: Name; Email, Phone and Notes (optional); RSVP (defaults to Pending). Errors appear under each field ("Enter the guest's name.", "Enter a valid email address."). Keyboard focus starts in the Name field.
4. **The table** shows each guest with a coloured **RSVP pill**. Picking a new status updates the pill and totals instantly.
5. **Search:** typing "chloe" finds "Chloé Nguyen" (accents and case don't matter). No matches shows "No guests match …".
6. **Edit** (pencil icon) opens the same form, pre-filled. **Delete guest** inside it asks "Delete Chloé Nguyen? This removes the guest and their RSVP. It can't be undone." Focus starts on **Cancel**.
7. **Phones:** the table shows the name with the email and phone in small text underneath, the RSVP pill, and the edit button. **Laptops** add Email, Phone and Notes columns. Nothing scrolls sideways.
8. **Screen readers** hear "Amara Okafor is now declined.", "Ben Carter was added." and so on, through a polite live region.

## 8. How the feature works technically

- **Server Components for reading, a client component for interacting.** `page.tsx` loads guests on the server (with RLS) and passes them to `<GuestManager>`, which handles search, dialogs and optimistic updates.
- **Optimistic UI with React 19's `useOptimistic`:**
  ```ts
  const [optimisticGuests, applyRsvp] = useOptimistic(guests, (state, change) =>
    state.map((g) => (g.id === change.id ? { ...g, rsvp_status: change.status } : g)));
  ```
  - Inside `startTransition`, `applyRsvp` changes the UI immediately, then the Server Action runs.
  - When the transition ends, React drops the optimistic layer and shows the real `guests` prop, which `revalidatePath` has refreshed.
  - If the action failed, the real data still has the old status, so **the rollback is automatic**.
- **Totals and search are computed with `useMemo`** from the optimistic list, so the totals change the instant the pill does.
- **Search is client-side** (`filterGuests`): with a few hundred guests in memory, it's instant and needs no extra requests. Unicode normalisation (`NFD` and stripping `\p{Diacritic}`) makes it accent-insensitive.
- **Sorting in JavaScript with `Intl.Collator("en", { sensitivity: "base" })`:** "Émile" sorts next to "Emma", not after "Z", which a plain database `order by` might do depending on its collation.
- **Native `<dialog>` modal:**
  - `showModal()` gives focus trapping, an inert background, Escape to close, and focus return to the opening button, all for free.
  - On open, focus moves to `[data-autofocus]` or the first field.
  - It only reports **user-initiated** closes (see bug 5).
- **Forms** reuse the Slice 2 pattern: `useActionState`, server returning `{status, message, fieldErrors, values}`, and a `key` remount. On `saved`, the parent closes the dialog and announces the result.
- **The dashboard** calls `getRsvpCounts`, which selects only one column. Less data over the wire, and `countRsvps` is reused.
- **Responsive table without duplicate markup:** one `<table>`, with columns shown by breakpoint (`hidden md:table-cell` and so on), and contact details under the name on small screens. One set of controls means no duplicate labels, so tests and screen readers stay unambiguous.

## 9. Security considerations implemented

| Risk | What we did |
| --- | --- |
| Reading another user's guests (personal data) | RLS `select` via `is_event_owner(event_id)`. Tested with two users and signed out. |
| Adding, editing or deleting guests on someone else's event | RLS on insert, update and delete. Tested: rows unchanged. |
| Moving a guest to another event | `event_id` isn't in the update grant. Tested: the error is raised and the row is unchanged. |
| Probing ownership through the API | `is_event_owner` can't be run by signed-out visitors. Confirmed on the live database ("permission denied for function"). |
| Search-path hijacking in a `security definer` function | `set search_path = ''` and fully qualified names. |
| Invalid or oversized data | Zod in the app, plus database checks (enum, lengths, email pattern). Tested by inserting bad rows directly. |
| Orphaned personal data | `on delete cascade` from events. Tested: deleting an account removes its guests. |
| Tampered action arguments | UUID checks, status allow-list, and "no row back" treated as failure. |
| Leaking database errors | Generic messages to the user. |
| Accidental deletion | A confirmation dialog, with focus starting on Cancel. |
| Tests touching production | Database and browser tests run only against local Supabase in CI. The 300-guest seed uses the **local** service key only. |
| Privacy (NFR-4) | Only the five PRD fields are stored, and contact fields are optional. |

## 10. Tests added

**Unit tests (`packages/core/src/guests.test.ts`): 18**
- `guestSchema`:
  - Trims, lowercases email, and defaults to Pending.
  - Only the name is required; empty optional fields become `null`.
  - A friendly error for every field.
  - **4 accepted phone formats**: `+1 416 555 0199`, `416.555.0199`, `(416) 555-0199 x12`, and a UK number.
  - **3 rejected**: `555`, `phone`, `12-34`.
- `countRsvps`: mixed statuses, and an empty list.
- `filterGuests`: accent- and case-insensitive names, email matching, and a blank query returns everyone.
- `sortGuestsByName`: accent-aware order, without mutating the input.
- Labels for every status, and the form ↔ database mapping.

**Database integration tests (`guests-rls.int.test.ts`, local Supabase): 8**
1. The owner can read, update and change the RSVP (and new guests default to Pending).
2. Hidden from other users and signed-out visitors.
3. Another user can't add, edit or delete guests on someone else's event.
4. A guest can't be moved to another event.
5. Invalid values are rejected by the database (empty name, bad email, unknown status, notes too long).
6. The owner can delete a guest.
7. Signed-out callers can't run `is_event_owner`.
8. Deleting an account removes its event's guests (cascade).

**Browser tests (`e2e/guests.spec.ts`), each on desktop and phone**
1. **Full flow:**
   - Sign up and create an event.
   - The dashboard's "Add your first guest" link, then the empty state.
   - Dialog validation and an accessibility check.
   - Add 3 guests (one Attending) and check the totals.
   - **No sideways scrolling.**
   - Change an RSVP: the totals update and the change survives a reload.
   - Accent-insensitive search, and the "no matches" message.
   - Edit a guest.
   - Delete from the edit dialog (focus on Cancel).
   - The dashboard shows "2 guests" and "1 attending · 1 declined · 0 pending".
2. **300 guests (NFR-2):**
   - Seed 300 rows with the local service key.
   - The page shows Guest 300 in under 5 seconds, with 301 rows (header plus 300) and Invited = 300.
   - Changing one RSVP updates Attending from 100 to 101.

**Local checks on a throwaway page (deleted afterwards):**
- Accessibility on the list, the add dialog and the delete dialog.
- Escape closes a dialog and focus returns.
- The empty state.
- 300 guests visible in about 1 second even in the slower development mode, with search in about 0.2 seconds.
- The table fits a phone exactly (378 of 378 px).

## 11. Bugs encountered

1. **The whole page scrolled sideways on phones** (516 px wide on a 412 px screen). The `<main>` area is a flex item, and flex items default to `min-width: auto`, so the wide table pushed `<main>` past the screen.
2. **Still 464 px wide after fixing that.** Every ancestor now fit, and even a narrow *desktop* window overflowed, but only when the table was showing. The cause: the table's screen-reader-only text (`.sr-only`, the "Actions" header and the caption) is `position: absolute`. **Absolutely positioned elements escape an `overflow` container unless that container is positioned**, so invisible text at the table's right edge stretched the page.
3. **The table was wider than a phone** (455 px in a 380 px card), so reaching Delete meant scrolling the table sideways.
4. **Opening a dialog focused the close (×) button** instead of the first field. `showModal()` focuses the first focusable element, and that was the close button.
5. **"Delete guest" closed the confirmation instantly.** Switching from the Edit dialog to the Delete dialog closed the edit `<dialog>` programmatically. The browser fires its `close` event a moment *later*, and that late `onClose` reset the state to "no dialog", cancelling the confirmation that had just opened.
6. **"1" looked like the letter "I"** in the totals ("Attending I"), the dashboard and the countdown. Cormorant Garamond uses old-style figures by default.
7. **TypeScript rejected a database test:** an array of different bad rows inferred a union type that Supabase's `insert` wouldn't accept.
8. **My own test assumption was wrong:** I expected searching "Guest 25" to match "Guest 025". It doesn't (the substring isn't there), so the count was 10 rows, not 11.
9. **OneDrive locked `.next` on almost every run** (`EINVAL … readlink`). I tried making `.next` a **junction**, a Windows folder shortcut, pointing outside OneDrive. Next.js then resolved files to their real location and couldn't find `node_modules` ("Cannot find module 'react/jsx-runtime'").
10. **Screenshots landed in `C:\c\Users\…`:** a Git Bash path (`/c/Users/…`) passed to Node on Windows is read as `C:\c\…`.
11. **A shell command failed on an apostrophe** ("who's") inside quoted inline JavaScript.
12. **The migration push reported "up to date"**: it had already been applied (from your terminal).

## 12. How the bugs were fixed

1. **`min-w-0` on `<main>`** in the app shell, so every current and future page is protected. The comment explains why.
2. **`relative` on the table's scroll card** (`relative overflow-x-auto`), so absolutely positioned screen-reader text is contained. I found it by measuring every ancestor's width and then comparing the page with and without guests and in a narrow desktop window, which proved it was a real CSS bug and not a phone-emulation quirk.
3. **One action per row:** each row keeps only **Edit**, and **Delete guest** moved into the edit dialog (still confirmed). The phone padding and the contact-line width were tightened; the table now fits exactly.
4. **Focus management in `Dialog`:** after `showModal()`, focus `[data-autofocus]` or the first field. `ConfirmDeleteDialog` marks **Cancel** as the starting focus, so Enter never deletes by accident.
5. **Only report user-initiated closes:** `Dialog` keeps `openRef` (the latest `open` prop), and the `close` handler calls `onClose` only if `openRef.current` is still true. Programmatic closes are ignored.
6. **`lining-nums`** (`font-variant-numeric: lining-nums`) next to `tabular-nums` on every number display. Confirmed with a before-and-after screenshot.
7. **Typed the test data** as `Record<string, unknown>[]`.
8. **Corrected the test** (10 rows: Guest 250 to 259).
9. **Removed the junction immediately** and went back to deleting `.next` before each run. The real fix is moving the repo out of OneDrive (for example `C:\dev\kims-planner`).
10. **Deleted the four stray screenshots** (checked first). An empty `C:\c` folder is left for you to remove.
11. **Used the editor** instead of inline JavaScript for edits containing quotes.
12. **Verified instead of assuming:** `supabase migration list --remote` showed all four applied, and signed-out probes were refused for the `guests` table and the `is_event_owner` function.

## 13. Key technical decisions and why they were chosen

- **One `is_event_owner()` helper for every event-owned table:** consistent, readable policies; one place to optimise or audit; and later slices just reuse it.
- **`security definer` with `search_path = ''`:** needed to read `events` inside a policy. The empty search path is the standard defence against hijacking.
- **Optimistic RSVP updates (`useOptimistic`):** RSVP changes are the most frequent action. Instant feedback matters, and rollback on failure comes free.
- **Client-side search and sort:** hundreds of rows are small, filtering in memory is instant, and `Intl.Collator` plus Unicode normalisation handle names like "Chloé" correctly.
- **Native `<select>` for the RSVP pill:** keyboard, screen-reader and mobile-picker support built in. The pill styling keeps Plum Wine text on light fills, and the coloured dot is decoration, never the only signal.
- **Native `<dialog>` instead of a library:** focus trap, inert background and Escape handling for zero dependencies (NFR-9: few dependencies).
- **Delete inside the edit dialog:** keeps the table phone-width, reduces accidental deletes, and is a familiar pattern.
- **One responsive `<table>`** (columns hidden by breakpoint) instead of separate desktop and mobile markup: no duplicate controls, so labels stay unique.
- **The dashboard fetches only `rsvp_status`:** the summary needs counts, not personal data.
- **A database email check that's looser than the app's:** the app gives friendly, precise errors, and the database is the final backstop against obviously bad data.
- **Phone validation by allowed characters plus at least 7 digits:** accepts real international formats and extensions without a heavy library.
- **Seeding 300 guests through the local service key** in the performance test: it measures the page, not 300 form fills, and it can't touch production.

## 14. What I learned from this slice

- **Child tables need ownership through their parent.** A reusable `security definer` helper keeps RLS policies short and consistent.
- **Two CSS gotchas behind one symptom (sideways scrolling):**
  - Flex items default to `min-width: auto`, so add `min-w-0` to let them shrink.
  - `position: absolute` children escape `overflow` containers unless the container is positioned (`relative`). Screen-reader-only text is absolutely positioned.
- **Debug layout by measuring, not guessing:** walking the ancestors' widths and comparing variants (with and without data, mobile vs desktop emulation) pinpointed the cause.
- **The native `<dialog>` is powerful, but its `close` event is asynchronous.** Programmatic closes fire it too, so guard against stale handlers.
- **Focus management is part of accessibility:** start where the user wants to act, and start on the safe choice in destructive dialogs.
- **Optimistic UI** makes frequent actions feel instant, and React 19 makes the rollback automatic.
- **Typography affects meaning:** old-style figures made "1" read as "I", so check numbers in display fonts.
- **Tooling on Windows:** Git Bash paths vs Windows paths, quoting in inline scripts, and OneDrive's interference with build folders.
- **Green CI before merging feels better.** This slice did it right.

## 15. Resume talking points

- Built a guest list and RSVP tracker (Next.js 15, React 19, Supabase) with optimistic updates, accent-insensitive search, accessible native dialogs, and live totals shared with the dashboard.
- Designed reusable PostgreSQL Row Level Security for event-owned data through a hardened `security definer` helper, plus column-level grants that prevent cross-event tampering. Verified with 8 integration tests.
- Met a performance requirement (300 guests in under 5 seconds in CI, about 1 second locally) with an automated Playwright test that seeds data through the database.
- Diagnosed a mobile overflow bug caused by flex sizing and absolutely positioned screen-reader text escaping a scroll container, and fixed it at the layout level for every page.
- Improved accessibility: focus management in modals, safe-default focus in destructive confirmations, live-region announcements, and WCAG 2.1 AA checks in CI.

## 16. Interview talking points

**"How do you secure child records like guests?"**
They're owned through their event. Every policy calls `is_event_owner(event_id)`, a `security definer` SQL function with an empty `search_path` that checks `events.owner_id = auth.uid()`. Column grants stop a guest being moved to another event, and `on delete cascade` makes sure deleting an account removes the personal data. Integration tests prove that another user and signed-out visitors can't read or change anything.

**"Explain your optimistic UI."**
The pill calls `applyRsvp` inside `startTransition`, which updates a `useOptimistic` copy of the list, so the pill and totals change instantly. The Server Action then writes to Postgres and revalidates the page. When the transition ends, React shows the real server data. If the write failed, the real data still has the old status, so the UI rolls back by itself, and I show an error.

**"Tell me about a hard bug."**
The guest page scrolled sideways on phones. Fixing the first cause, flex `min-width: auto` on `<main>`, wasn't enough: the page was still 52 px too wide. I measured every ancestor (all fit), then compared the page with no guests, with guests, and in a narrow desktop window. Only "with guests" overflowed, even on desktop. The cause was the table's screen-reader-only text: it's `position: absolute`, and absolutely positioned elements ignore an `overflow` container unless that container is positioned. Adding `relative` to the scroll card fixed it. I added a regression assertion to the browser test.

**"Any interesting React or browser behaviour?"**
The native `<dialog>` fires `close` asynchronously, including when you close it from code. When moving from the Edit dialog to the Delete confirmation, the late `close` event from the first dialog reset my state and closed the second. I guard with a ref holding the latest `open` prop and only call `onClose` for user-initiated closes.

**"How do you handle accessibility in dialogs?"**
- Native `<dialog>` with `showModal()` for the focus trap, inert background, Escape, and focus return.
- Focus moves to the first field, or to **Cancel** for deletes.
- Labelled by its heading, with a description.
- axe checks in CI cover the list and the dialogs.

**"Why client-side search?"**
A few hundred guests is tiny. Filtering in memory is instant, needs no network, and lets me handle accents properly with Unicode normalisation. If lists grew to tens of thousands, I'd move to server-side search with an index (for example Postgres trigram).

**"What would you improve?"**
- A server-side guest limit per event, to prevent abuse.
- Import and export (CSV) for planners. The PRD doesn't ask for it, so it would be a future slice.
- Virtualised rendering if lists ever got very large.
- Moving the repo out of OneDrive so local test runs stop failing.
