# Slice 8: Favourite vendors and track their status (development notes)

**PRD requirements:**
- **VND-3:** save (favourite) vendors from the directory to an event.
- **VST-1:** track each saved vendor through Saved → Contacted → Replied → Confirmed.
- **VST-2 (status part):** the status is visible and changeable; what Confirmed does to the budget comes in Slice 9.

**Shipped:**
- PR #19 (`04760ff`, merged as `30c0065`). **For the first time, the PR's checks were green before merging.** The `main` run after merging was green too: **48 of 48 Playwright tests passed, none skipped.** The Vercel production deploy completed.

**Live:** https://kims-planner-kimberlyb.vercel.app/app/vendors (the `saved_vendors` migration is applied on the live database, with RLS on and all four policies; it already held one saved vendor when checked).

---

## 1. Problem it solves

Slice 6 let people browse vendors, but there was nowhere to keep the ones they liked or remember who they'd already emailed. Slice 8 adds:

- **A heart on every directory card** and a **Save to My vendors** button on every profile.
- **My vendors:** the event's saved vendors, grouped by category, each with a **status** (Saved, Contacted, Replied, Confirmed) and a **Remove** button.
- **Find vendors / My vendors** tabs to move between the directory and the saved list.
- **A Vendors card on the dashboard** ("2 vendors · 1 confirmed · 1 contacted").

Free users move statuses by hand (a founder decision). Premium outreach (Slices 16 and 17) will set Contacted and Replied automatically.

## 2. User problem or business need

- **User:** "I've found three bakers I like. I emailed one yesterday and another replied. I need one place that tells me where I am with each."
- **Business:** My vendors is where Premium starts. Outreach (Slice 14) begins by selecting saved vendors in one category, and Confirm Vendor (Slices 9 and 20) works on a saved vendor. A free list that people actually use makes the upgrade feel natural.
- **Privacy:** which vendors a couple is considering is private planning data, so only the event's owner may see or change it.

## 3. Database tables involved and why they exist

Everything is in `supabase/migrations/20261208025047_saved_vendors.sql`.

### `vendor_status` (new enum)
`saved`, `contacted`, `replied`, `confirmed`, in order. An unknown status can't be stored.

### `public.saved_vendors` (new table)

| Column | Rule | Why |
| --- | --- | --- |
| `id` | uuid, generated | Used by status changes. |
| `event_id` | → `events`, **on delete cascade** | A saved vendor belongs to one event. |
| `vendor_id` | → `vendors`, **on delete cascade** | If an admin deletes a vendor, it leaves everyone's lists. |
| `status` | `vendor_status`, default `saved` | VST-1. |
| `created_at`, `updated_at` | timestamps | `updated_at` kept by the shared trigger. |

- **`unique (event_id, vendor_id)`:** a vendor can only be saved once per event. Its index also serves "this event's saved vendors" lookups.
- **Index on `vendor_id`:** for the foreign key (deleting a vendor from the directory).

**Row Level Security** (all through `is_event_owner(event_id)` from Slice 4):

| Policy | Rule |
| --- | --- |
| Read | the event is yours |
| Save (insert) | the event is yours **and** `exists (select 1 from vendors where id = vendor_id)` |
| Update | the event is yours (before and after) |
| Remove (delete) | the event is yours |

The insert check's sub-select runs **under the vendors RLS policies**, so a regular user can only save a vendor they can see: a published one.

**Column grants:**
- `revoke all` from `anon` and `authenticated`.
- `select` and `delete` for `authenticated`.
- `insert (event_id, vendor_id)` only: a new row always starts as Saved.
- `update (status)` only: a saved row can't be moved to another event or vendor, and ids and timestamps are never set by the client.

**Deliberately left for Slice 9:** the plan listed `confirmed_cost`, `confirmed_snapshot` and `confirmed_at` here. They'd have no writer until Slice 9's confirm function, so Slice 9 adds them together with that function.

## 4. API endpoints involved and their purpose

**Server Actions** in `app/(app)/app/events/[eventId]/vendors/actions.ts`. Each one runs `requireUser()`, checks ids are UUIDs, and lets RLS decide ownership.

| Action | Purpose |
| --- | --- |
| `saveVendor(eventId, vendorId)` | Inserts a Saved row. A duplicate (Postgres `23505`, e.g. a double tap or another tab) counts as success: it's already where the user wants it. |
| `unsaveVendor(eventId, vendorId)` | Deletes the event's row for that vendor. |
| `setSavedVendorStatus(eventId, savedVendorId, status)` | Checks the status with `isVendorStatus`, then updates it. |

Each refreshes `/app/vendors` (hearts, profiles) and `/app/events/{eventId}` (My vendors, dashboard).

**Server-only data helpers** in `lib/saved-vendors.ts` (cached per request):
- `getSavedVendors(eventId)`: rows with the vendor's name, category and city (an embedded `vendor:vendors(...)` select), plus `unlistedCount` for vendors that are now hidden.
- `getSavedVendorStatuses(eventId)`: a `vendor id → status` map for hearts and profiles.
- `getSavedVendorCounts(eventId)`: status totals for the dashboard.

## 5. Files created or modified and why they are important

### Database
- **`supabase/migrations/20261208025047_saved_vendors.sql`:** enum, table, indexes, trigger, RLS and grants.

### Shared logic (`packages/core/src`)
- **`saved-vendors.ts`:**
  - `VENDOR_STATUSES`, `vendorStatusLabel`, `isVendorStatus`.
  - `VENDOR_STATUS_FILL`: each status's badge colour as a palette name, so contrast can be tested.
  - `countVendorStatuses`, `vendorStatusSummary` ("1 confirmed · 1 replied · 2 saved", furthest along first).
  - `groupSavedVendors`: groups by category in directory order, sorted by name, skipping empty categories.
- **`saved-vendors.test.ts`:** 7 unit tests (core now has 136).
- **`index.ts`:** exports the module.

### Web app
- **`app/(app)/app/events/[eventId]/vendors/page.tsx`:** My vendors (heading, tabs, list or empty state, "no longer listed" note).
- **`app/(app)/app/events/[eventId]/vendors/actions.ts`:** the three Server Actions.
- **`lib/saved-vendors.ts`:** the data helpers.
- **`components/vendors/favorite-button.tsx`:** the heart (`icon`) and the profile button (`button`).
- **`components/vendors/saved-vendor-list.tsx`:** grouped list, status pickers, Remove with confirmation.
- **`components/vendors/vendor-status.tsx`:** `StatusBadge` and `VendorStatusSelect`.
- **`components/vendors/vendor-tabs.tsx`:** the Find vendors / My vendors switch.
- **`components/vendors/vendor-card.tsx`, `vendor-directory.tsx`, `vendor-profile.tsx` (modified):** hearts, the Save button and the status line.
- **`app/(app)/app/vendors/page.tsx` and `[vendorId]/page.tsx` (modified):** load the user's event and saved statuses; show "Create your event" when there's no event.
- **`app/(app)/app/events/[eventId]/page.tsx` (modified):** the dashboard Vendors card; Coming up is now full width on laptops so the grid stays even.
- **`components/app-shell/nav-items.ts`, `app-nav.tsx` (modified):** an `alsoActive` option so "Vendors" stays highlighted on My vendors.
- **`components/ui/confirm-delete-dialog.tsx` (modified):** a `pendingLabel` option ("Removing…" instead of "Deleting…").

### Tests
- **`tests/integration/saved-vendors-rls.int.test.ts`:** 9 database tests.
- **`e2e/saved-vendors.spec.ts`:** 3 browser tests, each on desktop and phone.

## 6. Authentication flow step by step

No new login logic. This is how auth applies here.

**Opening My vendors (`/app/events/{id}/vendors`)**
1. **Middleware** checks the session cookie. Signed out means `/login?next=…` (confirmed on the live site).
2. **The app layout** runs `requireUser()`.
3. **The page** calls `getEventOr404(id)`. Another user's event, or a made-up id, returns no row under RLS, so it's a 404.
4. **`getSavedVendors`** selects as the user; RLS returns only rows on events they own.

**Tapping a heart**
1. The heart fills instantly (optimistic).
2. `saveVendor` runs on the server: `requireUser()`, UUID checks, then an insert **as the user**.
3. Postgres checks the column grant (`event_id`, `vendor_id` only), then the policy: the event is theirs, and the vendor is visible to them (published).
4. On failure the heart rolls back and an error appears; on success the pages are refreshed.

## 7. How the feature works from the user's perspective

1. **Directory:** a heart in the top-right corner of each card. Tap it to save; it fills in, and the tab reads "My vendors (1)".
2. **Profile:** a **Save to My vendors** button. Once saved it becomes **Remove from My vendors**, with "Status: Saved" and a **Change it in My vendors** link.
3. **My vendors:** "Keep track of who you've contacted, who replied, and who you've booked." A summary ("3 vendors · 1 confirmed · 1 contacted · 1 saved"), then sections like **Bakers (2)** and **Florists (1)**.
4. **Each vendor:** name (links to the profile), city, a **status pill** and **Remove**. Changing the pill is instant and announced ("Sweet Layers Bakery is now contacted.").
5. **Status colours:** Saved (ivory), Contacted (pink), Replied (warm beige), Confirmed (white with a sage border and a tick).
6. **Removing:** Remove asks first ("Remove Sugar & Lace Cakes from My vendors?"). Un-hearting a vendor that's past Saved also asks, because its status would be lost ("Its status (Contacted) will be lost."). A vendor still at Saved is removed straight away.
7. **Empty list:** "You haven't saved any vendors yet." with a **Find vendors** button.
8. **Dashboard:** a **Vendors** card ("2 vendors", "1 confirmed · 1 contacted", **Open My vendors**), or **Find vendors** when the list is empty.
9. **No event yet:** the directory shows "Create your event to save vendors you like…" and no hearts.

## 8. How the feature works technically

- **One "Vendors" nav item, two pages:** the phone tab bar has room for five items, so My vendors lives under Vendors, reached by the tabs. `alsoActive` keeps "Vendors" highlighted on `/app/events/{id}/vendors`.
- **Which event?** Free users have one event, so pages use the first of `getMyEvents()`, the same rule as the app layout. Slice 13's event switcher will choose the current event for Premium users.
- **Hearts above a stretched link:** directory cards are one big link (the heading link's `::after` covers the card). The heart sits in an absolutely positioned box with `z-10`, so it's clickable on its own, and the card text has right padding so it never runs under it.
- **A real toggle button:** the heart uses `aria-pressed` with a fixed accessible name ("Save Sweet Layers Bakery"), so screen readers say "Save Sweet Layers Bakery, toggle button, pressed". The profile button changes its visible label instead and doesn't use `aria-pressed`, because a toggle's name shouldn't change.
- **Optimistic everywhere:** `useOptimistic` for hearts and status pills; React rolls the value back if the Server Action fails.
- **Status picker:** a native `<select>` styled as a pill (like the RSVP pill), so keyboards, screen readers and the phone's own picker all work.
- **Hidden vendors:** the embedded `vendor:vendors(...)` select returns `null` for a vendor the user can no longer see. Those rows are left out of the list and counted in a note: "1 saved vendor is no longer listed in the directory…".
- **Grouping and sorting in core:** `groupSavedVendors` uses directory category order and an `Intl.Collator`, so "Ávila Cakes" sorts before "sweet Layers" regardless of accents and case.

## 9. Security considerations implemented

| Risk | What we did |
| --- | --- |
| Seeing someone else's saved vendors | RLS read through `is_event_owner`. Tested for another user and signed-out visitors. |
| Saving to someone else's event | Insert policy checks event ownership. Tested. |
| Changing or removing someone else's vendors | Update and delete policies. Tested: nothing changes. |
| Saving hidden or made-up vendors | The insert check's sub-select runs under vendors RLS: only visible (published) vendors. Tested both. |
| Starting a row as Confirmed | `insert` granted on `event_id` and `vendor_id` only. Tested. |
| Moving a row to another event or vendor | `update` granted on `status` only. Tested. |
| Setting ids or timestamps | Not granted. Tested. |
| Invalid statuses | The enum in the database, plus `isVendorStatus` in the action. Tested. |
| Duplicates | `unique (event_id, vendor_id)`. Tested (`23505`); the app treats it as already saved. |
| Leaking hidden vendors' details | The embedded select returns `null` under RLS; the app shows only a count. Tested. |
| Accidental loss of progress | Confirmation before removing a vendor past Saved, and on My vendors. |
| Unreadable status colours | Each badge fill is contrast-tested in core (Plum text ≥ 4.5:1), and Confirmed has a tick. |

## 10. Tests added

**Unit tests (`packages/core/src/saved-vendors.test.ts`): 7**
1. The four statuses in order, with labels.
2. `isVendorStatus` accepts only valid statuses (not "Replied", "booked", empty, null, numbers).
3. Badge text passes WCAG AA on every status colour.
4. `countVendorStatuses` and `vendorStatusSummary`.
5. Empty lists.
6. `groupSavedVendors`: directory order, accent- and case-insensitive name sort, empty categories skipped.
7. No groups for no vendors.

**Database integration tests (`saved-vendors-rls.int.test.ts`, local Supabase): 9**
1. Saving a vendor starts it as Saved.
2. The same vendor can't be saved twice to one event.
3. Unpublished and made-up vendors can't be saved.
4. A saved vendor moves through every status; an invalid status is refused.
5. Only the status can change: not the event, vendor, ids or timestamps; a new row can't start as Confirmed.
6. Other users and signed-out visitors can't see saved vendors.
7. Other users can't save to, change or remove from someone else's event.
8. When a vendor is unpublished, the row stays but its details come back as `null`.
9. Rows go when the owner removes them, or when the vendor or event is deleted.

**Browser tests (`e2e/saved-vendors.spec.ts`), each on desktop and phone**
1. **Full flow:**
   - The dashboard Vendors card starts empty.
   - Heart two bakers (`aria-pressed`, announcement, "My vendors (2)"), accessibility check.
   - Save a florist from its profile; the Remove button and status line appear.
   - My vendors: grouped headings, summary, the tab is `aria-current`, "Vendors" stays highlighted.
   - Change statuses; they survive a reload; no sideways scrolling; accessibility check.
   - Remove with confirmation (Cancel focused first).
   - Un-hearting a Contacted vendor asks first; Cancel keeps it.
   - A Saved vendor is removed straight away and stays removed after a reload.
   - The dashboard card shows the totals and links to My vendors.
2. **No event:** a "Create your event" link, and no hearts or Save button.
3. **Someone else's event:** a 404 when signed in; the login page when signed out.

**Local check on a throwaway page (deleted afterwards):** hearts, tabs, badges, the grouped list and the dashboard card at desktop and phone sizes, with sample data: no accessibility violations, no sideways scrolling, a 44px heart, and the "asks first" dialog. I also reviewed screenshots.

## 11. Bugs encountered

1. **Users can't delete events:** my first integration test deleted an event as its owner, but `events` has no delete grant yet (account deletion comes in Slice 26).
2. **Test selectors that would have matched hidden text:** checking that "Sugar & Lace Cakes" was gone with `getByText` would also have found the screen-reader announcement "Sugar & Lace Cakes was removed…".
3. **A sample vendor on the wrong page:** the "no event" test opened Sweet Layers Bakery from the unfiltered directory, but alphabetically it's on page 2.
4. **Port 3000 busy:** a preview server from this session was running, so Playwright couldn't start its own server.
5. **"Internal Server Error" on the preview page:** after stopping that server, the build it had been running alongside was broken.

## 12. How the bugs were fixed

1. **Used the service role** for that one step, with a comment explaining why.
2. **Checked the link instead:** `getByRole("link", { name: "Sugar & Lace Cakes" })` must have a count of 0.
3. **Filtered to Bakers first** (`/app/vendors?category=bakers`).
4. **Checked what it was first** (this session's preview server, with no browser tabs open), then stopped it.
5. **Deleted `.next` completely and rebuilt.** Both sizes then passed. This is the same OneDrive and `.next` fragility as before; moving the repo out of OneDrive is still the lasting fix.

## 13. Key technical decisions and why they were chosen

- **Saved vendors belong to an event, not a user:** a couple planning a wedding and a birthday needs separate lists. It also fits the outreach design (one inquiry per event and category).
- **Hearts in the directory, not only on profiles:** saving while browsing is the natural moment.
- **Duplicate saves treated as success:** a double tap or a second tab shouldn't show an error for something that's already true.
- **Confirmation only when something would be lost:** a vendor still at Saved can be un-hearted instantly; anything further along asks first. On My vendors, Remove always asks, since it's a deliberate list action.
- **No separate nav item:** five phone tabs stay five; tabs at the top of both vendor pages are clearer than a sixth icon.
- **Status colours from the palette, tested for contrast:** fills are named palette colours in core, so the test runs against the real tokens.
- **Confirmed columns deferred to Slice 9:** no columns without a writer.
- **Cascade on vendor delete:** a deleted vendor has nothing to show. Slice 9's confirmed snapshot is where details are kept for booked vendors; Slice 9 should revisit this rule for Confirmed vendors.

## 14. What I learned from this slice

- **RLS policies can check other tables under the caller's own RLS:** the insert policy's sub-select on `vendors` only sees what the user can see, which gives "only published vendors" for free.
- **Column grants make "only the status can change" a database rule,** not a convention in the code.
- **Embedded selects respect RLS too:** a hidden vendor comes back as `null`, which the UI has to handle.
- **A stretched-link card needs care for a second control:** layering (`z-10`) and padding.
- **`aria-pressed` toggles need a fixed name;** changing the name and the pressed state together confuses screen readers.
- **Screen-reader text counts in text-based test selectors;** role-based selectors are more precise.
- **Waiting for green checks before merging works:** this was the first slice where the PR was green before merge, and `main` stayed green.

## 15. Resume talking points

- Built favourites and status tracking for a vendor directory (Next.js 15 Server Actions, Supabase): heart toggles, a grouped "My vendors" page with optimistic status changes, and a dashboard summary.
- Enforced per-event privacy and data integrity in PostgreSQL: Row Level Security through an ownership function, an insert policy that only accepts published vendors, unique constraints, and column-level grants so only the status can change.
- Wrote 9 integration tests for permissions and data rules and end-to-end flows on desktop and mobile, plus contrast tests that check status colours against the design tokens.
- Designed accessible interactions: `aria-pressed` toggles, native selects styled as pills, confirmation dialogs focused on Cancel, and live-region announcements.

## 16. Interview talking points

**"How do you stop someone saving a hidden vendor?"**
In the insert policy: the event must be theirs, and `exists (select 1 from vendors where id = vendor_id)` must be true. That sub-select runs under the vendors table's own RLS, so a regular user only sees published vendors. A hidden or made-up vendor fails the check, and an integration test proves it.

**"How do you make sure only the status can change?"**
Column-level grants: `insert (event_id, vendor_id)` and `update (status)`. Postgres refuses anything else before RLS is even checked: moving a row to another event, starting a row as Confirmed, or setting timestamps. Tests cover each one.

**"What happens if the vendor is unpublished after someone saved it?"**
The row stays, but the embedded vendor select returns `null` under RLS. The page leaves it out and shows "1 saved vendor is no longer listed in the directory". If the vendor is deleted, the row goes too (cascade). Slice 9 will store a snapshot of confirmed vendors' details.

**"How does the heart work on a card that's already a link?"**
The card's heading link stretches over the whole card with `::after`. The heart is in a separate layer above it (`z-10`), so it can be clicked on its own. It's a real `<button>` with `aria-pressed` and a fixed name ("Save Sweet Layers Bakery"). The change is optimistic, and if the server refuses, React rolls it back.

**"Why ask before removing some vendors but not others?"**
Removing a vendor at Saved loses nothing; you can save it again. Removing one at Contacted or Confirmed loses its progress, so the heart asks first, with Cancel focused so Enter never removes by accident.

**"What would you improve?"**
- Keep confirmed vendors when an admin deletes the profile (Slice 9's snapshot).
- Notes per saved vendor (comparison notes come in Slice 19).
- Manage saved vendors across several events once Premium allows more than one (Slice 13).
- Let people remove vendors that are no longer listed.
