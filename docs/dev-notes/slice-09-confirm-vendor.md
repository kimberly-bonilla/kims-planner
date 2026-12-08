# Slice 9: Confirming a vendor highlights the budget line (development notes)

**PRD requirements:**
- **VST-2:** setting a vendor to Confirmed connects it to the budget.
- **BUD-4 (confirmed-vendor part):** the matching budget line is highlighted and asks for the agreed price, which the user always enters themselves.
- **CNF (free half):** confirming saves the vendor's contact details. Premium's one-click Confirm Vendor from the hub (Slice 20) reuses the same database function.

**Shipped:**
- PR #21 (`40a0f4c`, merged as `1353805`). It was merged while its checks were still running.
- CI on PR #21 failed 3 browser tests, and the `main` Build failed. Fix PR #22 (`cb75ca7`, merged as `a1fe14c`) fixed the tests: its run passed 50 of 50.
- The `main` Build kept failing because the Google Fonts download crashed. Fix PR #23 (`2e7a516`, merged as `19102fb`) self-hosts the fonts. CI on `main` then passed every step, with 50 of 50 browser tests, and Vercel deployed it.

**Live:** https://kims-planner-kimberlyb.vercel.app (the `confirm_vendor` migration is applied on the live database: the 4 new columns, `confirm_saved_vendor()` and all 3 triggers are present, and 3 vendors were already confirmed when checked).

---

## 1. Problem it solves

After Slice 8, "Confirmed" was just a label. Booking a vendor is the moment their price becomes real, and the budget didn't know about it. Slice 9 connects the two:

- **Confirming a vendor in My vendors** saves their contact details and finds their budget line (bakers → Cake, florists → Flowers, …).
- **The line is highlighted** on the Budget page ("Add the price you agreed with Sweet Layers Bakery"), and a box at the top lists every confirmed vendor still waiting for a price.
- **Entering the actual cost clears the highlight.** The app never fills in a price.
- **No line to use?** My vendors offers **Add a Cake budget line**, which creates the category if needed and a line named after the vendor.

It also fixes a gap from Slice 8: **confirmed vendors are no longer lost** when an admin deletes them from the directory.

## 2. User problem or business need

- **User:** "We just booked the baker. I want my budget to remind me to put in the $1,250 we agreed, and I don't want to lose their phone number if they disappear from the app."
- **Business:** an accurate "actual" total is what makes the budget useful, and confirmed vendors are where the big numbers come from. This is also the base for Premium's Confirm Vendor (Slice 20) and the weekly budget reminder (Slice 21b), which looks for lines still needing a price.
- **Trust:** the price must come from the user. Guessing it, or copying the estimate, would make the budget look accurate when it isn't.

## 3. Database tables involved and why they exist

Everything is in `supabase/migrations/20261208190154_confirm_vendor.sql`. No new tables.

### `saved_vendors` (new columns and rules)

| Change | Why |
| --- | --- |
| `confirmed_at timestamptz` | When it was confirmed. Cleared by a trigger when the status moves away from Confirmed. |
| `confirmed_snapshot jsonb` | Business name, category, city, email, phone and website at the moment of confirming. |
| `unique (id, event_id)` | Lets expenses reference a saved vendor *and its event* together. |
| `vendor_id` now nullable, foreign key **on delete set null** | Deleting a vendor from the directory keeps confirmed rows (with their snapshot). |
| `vendors_before_delete` trigger | Before a vendor is deleted, removes the *unconfirmed* saved rows (Slice 8's behaviour for them). `security definer`, because an admin's RLS can't reach other users' rows. |

### `expenses` (new columns)

| Change | Why |
| --- | --- |
| `needs_price boolean default false` | The highlight. |
| `source_saved_vendor_id uuid` | Which saved vendor the line belongs to. |
| Foreign key `(source_saved_vendor_id, event_id) → saved_vendors (id, event_id)` **on delete set null (source_saved_vendor_id)** | A line can only link to a vendor saved to the *same* event. Removing the saved vendor unlinks the line but keeps it (Postgres 15+ column-list syntax; live is 17). |
| Partial indexes on `needs_price` and on the link | Fast lookups for the banner now and the weekly reminder later. |
| `expenses_clear_needs_price` trigger | Setting `actual_cost` sets `needs_price = false`, whoever writes it (web, future mobile, SQL). |

**No new client grants.** The client still can't write `needs_price`, the link, `confirmed_at` or the snapshot. Only the confirm function and the triggers write them.

### `confirm_saved_vendor(target_saved_vendor_id, budget_category, create_budget_line default false)` (new function)

One transaction:
1. **Checks ownership** (`is_event_owner`). Someone else's or a missing saved vendor raises "not found" (`P0002`). The category name must be 1 to 60 characters (`22023`).
2. **Confirms:** status, `confirmed_at`, and a snapshot of the vendor's details. If the vendor was deleted, the previous snapshot is kept.
3. **Finds the line:** one already linked to this vendor; otherwise the **only** unpriced, unlinked expense in the matching category (case-insensitive name match).
4. **Flags it** (`needs_price`), unless its actual cost is already set.
5. **Otherwise** returns `needs_line`, or with `create_budget_line` creates the category (if missing) and a line named after the vendor.

Returns `flagged`, `priced`, `needs_line` or `created`.

**Why `security definer` (the plan said `security invoker`):** the function writes columns the client deliberately can't (flag, link, snapshot). Granting them to users so an invoker function could write them would also let anyone set them directly. Instead the function checks ownership itself, uses an empty `search_path`, and only touches rows of that one event, the same pattern as `is_event_owner()`.

## 4. API endpoints involved and their purpose

Server Actions in `app/(app)/app/events/[eventId]/vendors/actions.ts`:

| Action | Purpose |
| --- | --- |
| `confirmVendor(eventId, savedVendorId, createLine = false)` | Reads the vendor's category **on the server** (from the vendor, or the snapshot), maps it to a budget category with `budgetCategoryForVendor`, calls the RPC, checks the result with `isConfirmOutcome`, and returns `{ outcome, message }`. |
| `removeSavedVendor(eventId, savedVendorId)` (new) | Removes a My vendors row by its own id. Needed for confirmed vendors whose directory entry was deleted (no vendor id left). |
| `setSavedVendorStatus` (changed) | Now refuses `confirmed`: confirming must go through `confirmVendor` so the snapshot and budget step always happen from the app. |

**Data helpers:**
- `lib/saved-vendors.ts`: `getSavedVendors` embeds the vendor, the snapshot and the linked budget line (`expenses!expenses_source_saved_vendor_fkey(needs_price, category:budget_categories(name))`). Rows without a listed vendor are shown from the snapshot when there is one.
- `lib/budget.ts`: `getBudget` embeds each line's saved vendor (`saved_vendors!expenses_source_saved_vendor_fkey(status, confirmed_snapshot)`) and sets `needs_price_from` (the vendor's name) **only while the line needs a price and the vendor is still Confirmed**.

## 5. Files created or modified and why they are important

### Database
- **`supabase/migrations/20261208190154_confirm_vendor.sql`:** columns, constraints, three triggers and `confirm_saved_vendor()`.

### Shared logic (`packages/core/src/saved-vendors.ts`)
- `VENDOR_BUDGET_CATEGORY` and `budgetCategoryForVendor`: the founder's fixed mapping.
- `CONFIRM_OUTCOMES`, `isConfirmOutcome`, `confirmMessage`.
- **`saved-vendors.test.ts`:** 5 new unit tests (core now has 141).

### Web app
- **`app/(app)/app/events/[eventId]/vendors/actions.ts`:** `confirmVendor`, `removeSavedVendor`; confirmed is refused in `setSavedVendorStatus`.
- **`lib/saved-vendors.ts`:** snapshot fallback, `listed`, `budget_category`, `budget_line`; counts now match what My vendors shows.
- **`lib/budget.ts`:** `needs_price_from` on each expense.
- **`components/vendors/saved-vendor-list.tsx`:** confirming through `confirmVendor`, the per-vendor budget note (`BudgetNote`), "No longer in the directory" rows, removal by saved id.
- **`components/budget/budget-manager.tsx`:** `NeedsPriceBanner`, highlighted rows, and Plum text on highlighted rows on phones.

### Tests
- **`tests/integration/confirm-vendor.int.test.ts`:** 7 database tests.
- **`e2e/confirm-vendor.spec.ts`:** the confirm-and-price flow on desktop and phone.
- **`e2e/saved-vendors.spec.ts` (modified):** expects the new confirm message.

## 6. Authentication flow step by step

**Choosing Confirmed in My vendors**
1. The status pill shows Confirmed instantly (optimistic).
2. `confirmVendor` runs on the server: `requireUser()`, UUID checks.
3. It selects the saved vendor **as the user**: RLS returns nothing for another user's event, so the action fails without calling the database function.
4. It calls `confirm_saved_vendor` with the mapped category. The function runs as its owner, but **first** checks `is_event_owner(event_id)` for the signed-in user (`auth.uid()`), so ownership is checked twice.
5. The result decides the announcement and the row's budget note; the pages are refreshed.

**Entering the price** uses the existing `updateExpense` action (RLS through `is_event_owner`); the trigger clears the flag inside the same update.

## 7. How the feature works from the user's perspective

1. **My vendors:** choose **Confirmed** on a vendor's status pill.
2. **If there's one Cake line without a price:** "Sweet Layers Bakery is confirmed. Add the price you agreed in your Cake budget." The row shows that sentence and a **Go to Budget** link.
3. **If there's no line, or several:** "Bloom Theory is confirmed. Add a Flowers budget line to track the price." The row shows "Not in your budget yet." and **Add a Flowers budget line**.
4. **Budget page:** a box at the top, "Add the prices you agreed (2)", lists each vendor with its category and an **Add price** button. The matching lines are highlighted (pink with a rose stripe) with "Add the price you agreed with Sweet Layers Bakery".
5. **Add price** opens that line's edit form with Actual cost still empty. Saving a price removes the highlight and the vendor from the box.
6. **My vendors then says** "The price is in your Cake budget."
7. **Changing your mind:** moving the vendor back to Replied removes the highlight; the line stays in the budget.
8. **If the vendor leaves the directory:** a confirmed vendor stays in My vendors with its saved details and "No longer in the directory".

## 8. How the feature works technically

- **One transaction for the whole confirmation:** status, snapshot and budget flag either all happen or none do.
- **The mapping lives in core and is passed to the database:** the action reads the vendor's category on the server and sends the mapped name, so the browser can't choose it, and the future mobile app shares the same mapping.
- **"Only one candidate" rule:** with exactly one unpriced, unlinked line in the category, it's clearly the one. With several (e.g. "Engagement shoot" and "Wedding day"), the function doesn't guess: it asks, and creating a line goes into the existing category rather than a duplicate.
- **The highlight depends on two things:** `needs_price` **and** the linked vendor still being Confirmed. Moving away from Confirmed hides the highlight without another write; re-confirming shows it again if the price is still missing.
- **Clearing in a trigger, not in the app:** `before update of actual_cost` means any way of entering the price clears the flag.
- **Snapshots:** `confirmed_snapshot` keeps the vendor's details. My vendors falls back to it when the directory entry is hidden or deleted, so a booked vendor's phone number isn't lost.
- **Banner opens the existing edit dialog:** no new price form; "Add price" reuses `ExpenseForm` with the actual cost empty.

## 9. Security considerations implemented

| Risk | What we did |
| --- | --- |
| Confirming someone else's vendor | The function checks `is_event_owner` before doing anything; the action also selects the row as the user first. Tested (`P0002`, status unchanged). |
| Setting the flag, link or snapshot directly | No grants on those columns. Tested: each update is refused (`42501`). |
| Linking a line to another event's vendor | Composite foreign key `(source_saved_vendor_id, event_id)`. Tested even with the service role. |
| `security definer` misuse | Ownership check first, empty `search_path`, fully qualified names, only rows of that event; execute revoked from `anon`. |
| Unsafe category names | 1 to 60 characters, checked in the function (`22023`) and matching the budget category rules (core test). |
| Unexpected results | The action accepts only the four known outcomes (`isConfirmOutcome`). |
| Auto-filled prices | The function only ever sets the flag; the price comes from the user. The browser test checks Actual is "Not set" until entered. |
| Losing a booked vendor's details | Snapshot plus `on delete set null`; unconfirmed rows still go. Tested. |
| Admin deletes touching other users' data | Only the `security definer` delete trigger can remove other users' unconfirmed rows; nobody can call it directly. |
| Faint text on the highlight | Plum on Chablis (5.7:1); the phone amounts line switches from Cloak to Plum there (caught by axe). |

## 10. Tests added

**Unit tests (`packages/core/src/saved-vendors.test.ts`): 5 new**
1. Every directory category maps to the founder's budget category.
2. The suggested budget categories (Venue, Catering, Cake, Photography, Flowers, Entertainment) are all mapping targets.
3. Every mapped name passes the budget category rules.
4. `isConfirmOutcome` accepts only the four outcomes.
5. `confirmMessage` for each outcome.

**Database integration tests (`confirm-vendor.int.test.ts`, local Supabase): 7**
1. Confirming saves the snapshot and flags the only unpriced line (case-insensitive category); entering the actual cost clears it; confirming again returns `priced`.
2. No line returns `needs_line` (still confirmed); creating adds the category and a line named after the vendor. Two candidate lines also return `needs_line`, and creating uses the existing category.
3. Only the owner can confirm; blank, too-long and made-up inputs are refused.
4. The client can't set `needs_price`, the link, `confirmed_snapshot` or `confirmed_at`.
5. A line can't link to another event's saved vendor.
6. Moving back from Confirmed clears `confirmed_at` and keeps the line.
7. Deleting vendors keeps the confirmed row (with its snapshot, `vendor_id` null) and removes the unconfirmed one; confirming again works from the snapshot; removing the saved vendor unlinks the line.

**Browser test (`e2e/confirm-vendor.spec.ts`), on desktop and phone**
- Build a CAD budget with a Cake line and an empty Flowers category; save a baker and a florist.
- Confirm the baker: flagged message and note. Confirm the florist: `needs_line`, then **Add a Flowers budget line**. Accessibility check.
- Budget: the banner shows 2; both lines are highlighted; Actual shows "Not set"; no sideways scrolling; accessibility check.
- **Add price** → enter 1,250 → the highlight goes, the banner shows 1, and it survives a reload; the Actual total shows 1,250.00.
- My vendors says the price is in the budget; moving the florist back to Replied removes its highlight.

**Local checks:**
- **PGlite (Postgres 17 in Node), in a scratch folder:** all 9 migrations applied, then 19 checks of the function, triggers, refusals, foreign keys and vendor deletion, all passing.
- **A throwaway page (deleted afterwards):** every budget-note state, an unlisted confirmed vendor, the banner and highlighted lines on desktop and phone, with screenshots reviewed.

## 11. Bugs encountered

1. **The plan was out of date:** it said Slice 5 had added `needs_price` and `source_saved_vendor_id` to expenses. It hadn't.
2. **No way to run the SQL locally:** there's no Docker or Postgres on this machine, and integration tests only run in CI.
3. **A TypeScript union error:** handling both `setSavedVendorStatus` (message optional) and `confirmVendor` (message required) results in one branch made `setAnnouncement` receive `string | undefined`.
4. **Removing a vendor that left the directory:** I first called `unsaveVendor` with an extra argument; it removes by vendor id, which a deleted vendor no longer has.
5. **Faint text on phones:** axe found Cloak text (the phone amounts line) on the highlighted Chablis row: below 4.5:1.
6. **The Slice 8 browser test** expected the old "Bloom Theory is now confirmed." message.
7. **PR #21 was merged while CI was still running** (the same as Slices 6 and 7).
8. **CI failed after merging:**
   - **The PR run:** 3 browser tests failed. The confirm flow couldn't find "Add the price you agreed in your Cake budget." (desktop and phone), and the Slice 8 flow failed an accessibility check on phones (contrast 3.56:1 on the profile's Save button).
   - **The `main` run:** the Build step failed after 14 seconds, on both `1353805` and `a1fe14c`, although PR runs built the identical code (same git tree) and so did Vercel. The log said `TypeError: Cannot read properties of null (reading '1')` in Next's Google font loader, while loading Cormorant Garamond.

## 12. How the bugs were fixed

1. **Added the columns in this slice's migration** and noted the change here.
2. **Ran the migrations in PGlite:** Postgres 17 compiled to WebAssembly, with small stubs for Supabase's `auth` schema and roles. A script applied every migration, then signed in as two users (`set role authenticated` plus the JWT `sub` setting) and checked 19 behaviours. Every check passed before pushing. I also confirmed the live database runs Postgres 17, which the column-list `on delete set null` needs.
3. **Split the two cases** so each result type is handled on its own.
4. **Added `removeSavedVendor`,** which removes by the saved row's own id.
5. **Switched that line to Plum on highlighted rows,** following the project's rule (Cloak only on white or ivory), then re-ran the check.
6. **Updated the test** to the new message and to expect the "Add a Flowers budget line" button.
7. **No code change.** CI on `main` is the check, as for earlier slices (see Shipped). Branch protection would stop this.
8. **Two test-facing fixes (fix PR #22), then a build fix (fix PR #23):**
   - **The note and its link shared one paragraph,** so its text was "…Cake budget. Go to Budget" and an exact match on the sentence could never succeed. The sentence is now its own element. (My local preview checked the button and banner, not this sentence.)
   - **The Save button animated its colours** (`transition-colors`) when switching from filled to outlined, and axe ran mid-fade on the slower phone run, measuring a half-way colour. The button now switches instantly (`transition-none`), which also removes a brief moment of faint text for real users.
   - **The `main` Build failure:** at first the log couldn't be read (GitHub logs need sign-in), so I treated it as a one-off. It failed again on `a1fe14c`, and the pasted log showed the real cause. `next/font/google` downloads the fonts during the build and works out each file's type from the end of its link (`.woff2`). Google Fonts sent GitHub's build machine links with no file type, so that lookup returned nothing and the loader crashed. Our code was fine. PR builds had passed only because they ran before Google's reply changed, and Vercel was using fonts it had already downloaded.
   - **The fix:** the five font files we use are now in the repo (`apps/web/app/fonts/`: latin only, from Fontsource 5.3.1, with their SIL Open Font License files) and are loaded with `next/font/local`. The CSS variable names didn't change, so nothing else moved. Builds no longer need Google at all, and the live site makes zero requests to Google for fonts.

## 13. Key technical decisions and why they were chosen

- **`security definer` with an explicit ownership check,** instead of `security invoker` plus extra grants: keeps flag, link and snapshot unwritable by clients.
- **The app passes the mapped category name:** the mapping stays in one place (core) for web and mobile; the server, not the browser, reads the vendor's category.
- **Never guess between several lines:** a wrong highlight is worse than one extra click.
- **Prices are never filled in,** not even from the estimate.
- **Highlight = flag + still Confirmed:** un-confirming needs no clean-up writes, and re-confirming brings it back.
- **A trigger clears the flag:** the rule holds for every way the price is entered.
- **Confirmed vendors survive directory deletion:** the snapshot was planned anyway; keeping the row closes the Slice 8 gap.
- **Plain status updates can't confirm from the app:** `setSavedVendorStatus` refuses Confirmed, so the app always goes through the function. (The database itself still accepts a direct status update to Confirmed; it would just have no snapshot or budget flag.)
- **The banner reuses the edit dialog:** less new UI, one place to enter prices.

## 14. What I learned from this slice

- **`security definer` is fine when the function re-checks the caller:** it's how to allow one specific write without opening the column to everyone.
- **Composite foreign keys keep cross-table links inside one event,** and `on delete set null (column)` (Postgres 15+) clears only the link, not the event id.
- **Foreign-key actions can be paired with triggers:** "keep confirmed, remove the rest" needed a `before delete` trigger plus `set null`.
- **PGlite makes SQL testable without Docker:** real Postgres, in seconds, with a few stubs.
- **Accessibility checks catch colour mistakes on states you add later:** a highlight changes the background under existing text.
- **Plans drift:** check the schema before relying on what a plan says earlier slices did.
- **A build that downloads things can break without any code change:** self-hosting the fonts removed a network dependency from every build. When the same code passes in one place and fails in another, read the actual error before calling it a one-off.

## 15. Resume talking points

- Linked vendor booking to budgeting: confirming a vendor atomically records the booking, snapshots contact details, and flags the matching budget line for the agreed price (PostgreSQL function, Next.js Server Actions).
- Designed a `security definer` PostgreSQL function with explicit ownership checks and composite foreign keys, keeping sensitive columns unwritable by clients and links inside one event.
- Used triggers for data rules that must hold everywhere: clearing the "needs price" flag when a cost is entered, and preserving confirmed vendors when directory entries are deleted.
- Verified 9 migrations and 19 database behaviours locally with PGlite (Postgres in WebAssembly) before CI, plus 7 integration tests and an end-to-end flow on desktop and mobile.

## 16. Interview talking points

**"How does confirming a vendor update the budget?"**
One PostgreSQL function, `confirm_saved_vendor`, in one transaction. It checks the caller owns the event, marks the vendor Confirmed with a snapshot of its details, then finds the budget line: one already linked, or the only unpriced line in the matching category (bakers → Cake, from a fixed mapping in shared code). It flags that line so the UI highlights it. If there's no line, or more than one, it reports `needs_line` and the user can create one with one click.

**"Why `security definer`? Isn't that risky?"**
It writes columns clients aren't allowed to write: the flag, the link and the snapshot. The alternative was granting those columns to every user. The function re-checks ownership with `auth.uid()` first, has an empty `search_path` with fully qualified names, and only touches rows of that event. Integration tests prove another user gets "not found" and nothing changes.

**"How does the highlight go away?"**
A `before update of actual_cost` trigger sets `needs_price` to false whenever an actual cost is entered, from the web, the future mobile app or SQL. The UI also requires the vendor to still be Confirmed, so un-confirming hides it without extra writes.

**"How did you test SQL without a local database?"**
PGlite: Postgres 17 compiled to WebAssembly, running in Node. I stubbed Supabase's `auth` schema and roles, applied every migration, then switched to the `authenticated` role with a fake JWT subject to test RLS, grants and the function as two different users. It caught nothing this time, but it meant the PR was correct before CI ran.

**"What happens if an admin deletes a vendor someone booked?"**
A `before delete` trigger removes the unconfirmed saved rows, and the foreign key sets `vendor_id` to null on the confirmed ones. Their snapshot keeps the name, category, city and contact details, and My vendors shows them as "No longer in the directory".

**"What would you improve?"**
- Let the user pick which line when there are several candidates, instead of creating a new one.
- Show "prices to add" on the dashboard Budget card.
- Make the database refuse a direct status update to Confirmed, so the function is the only path (for the mobile app's direct Supabase access).
- Branch protection on `main`.
