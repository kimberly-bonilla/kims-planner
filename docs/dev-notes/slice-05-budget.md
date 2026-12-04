# Slice 5: Budget categories and expenses (development notes)

**PRD requirements:**
- **BUD-1:** suggested starting categories (Venue, Catering, Cake, Photography, Flowers, Entertainment), plus your own.
- **BUD-2:** add, rename and delete categories.
- **BUD-3:** expenses with an estimated cost and an actual cost.
- **BUD-4 (roll-up part):** totals per category and for the whole event. The "needs a price" highlight for confirmed vendors comes in Slice 9.
- **DSH-3:** the dashboard shows the budget totals.

**Shipped:** PR #11 (`983722c`, merged as `f9ba79d`). It was merged while its checks were still running; both the pull request run and the `main` run then finished **green** (the `check` job passed).
**Live:** https://kims-planner-kimberlyb.vercel.app

---

## 1. Problem it solves

"Keeping the budget under control" is one of the PRD's main user problems. Before this slice, people tracked costs in a spreadsheet and added up columns by hand. Slice 5 gives each event a **budget**:

- **Categories** to group costs (start with six suggested ones in one click, or make your own).
- **Expenses** inside each category, each with an **estimated** and an **actual** cost.
- **Live totals** for each category and for the whole event, with a clear **Over budget**, **Under budget** or **On budget** line.
- **A dashboard summary,** so the event's home page shows the estimated total and what's actually been spent.
- **Amounts in the event's currency** (CA$ or US$), as chosen in Slice 2.

## 2. User problem or business need

- **User:** "We guessed $5,000 for the venue, but the deposit was $5,200.50. Am I over budget overall, and by how much?"
- **Business:** the budget is a core free feature, and the PRD wants the free plan to be "genuinely useful". It's also the foundation for Premium: in Slice 9, confirming a vendor highlights its budget line and asks for the agreed price.
- **Trust:** money has to add up **exactly**. A budget app that shows $0.30000000000000004 or is off by a cent loses trust immediately.
- **Two countries:** Canadian and US couples both use it. The currency is a **label**, never converted, so "5,000" stays 5,000 whichever currency is chosen.

## 3. Database tables involved and why they exist

Everything is in `supabase/migrations/20261204002447_budget.sql`.

### `public.budget_categories` (new table)

| Column | Rule | Why |
| --- | --- | --- |
| `id` | uuid, generated | Unguessable id. |
| `event_id` | references `events`, **on delete cascade** | Each category belongs to one event. Deleting the event deletes its budget. |
| `name` | 1 to 60 characters | "Venue", "Decorations"… |
| `sort_order` | integer, default 0 | Keeps categories in the order they were added (suggested ones in PRD order). |
| `created_at`, `updated_at` | timestamps | `updated_at` kept by the reused `set_updated_at` trigger. |
| `unique (id, event_id)` | constraint | Not needed for uniqueness (the id is already unique). It exists so `expenses` can reference **category and event together** (see below). |

- **Unique index on `(event_id, lower(name))`:** one "Venue" per event, ignoring case, so "venue" is refused when "Venue" exists. Different events can each have a "Venue".
- **Index `(event_id, sort_order, created_at)`:** matches the page's query and order.

### `public.expenses` (new table)

| Column | Rule | Why |
| --- | --- | --- |
| `id` | uuid, generated | Unguessable id. |
| `event_id` | required | Stored on the row so RLS uses the same simple `is_event_owner(event_id)` check as every other table. |
| `category_id` | required | The category it belongs to. |
| `description` | 1 to 120 characters | "Deposit", "Tasting"… |
| `estimated_cost` | `numeric(12,2)`, optional, **≥ 0** | Exact decimal money. Empty means "don't know yet". |
| `actual_cost` | `numeric(12,2)`, optional, **≥ 0** | What was actually paid or agreed. |
| `created_at`, `updated_at` | timestamps | Order and audit. |

- **Composite foreign key `(category_id, event_id) → budget_categories (id, event_id)`, on delete cascade:**
  - An expense's category **must belong to the same event** as the expense. Without this, someone who owns two events could file an expense from event A under a category from event B, or a tampered request could point at another user's category id.
  - Deleting a category deletes its expenses (BUD-2: "removes its expenses").
- **Indexes:** `(category_id, created_at)` and `(event_id)`.

### Row Level Security and grants (both tables)
- **Policies:** select, insert, update and delete, each `using / with check (is_event_owner(event_id))`. That's the helper from Slice 4, reused unchanged.
- **Column grants:**
  - Signed-out visitors (`anon`) get nothing at all.
  - Categories: insert `(event_id, name, sort_order)`, update only `(name, sort_order)`.
  - Expenses: insert `(event_id, category_id, description, estimated_cost, actual_cost)`, update `(category_id, description, estimated_cost, actual_cost)`.
  - `event_id` is **never updatable**, so nothing can be moved to another event. An expense *can* change category, but the composite foreign key keeps it inside the same event.

## 4. API endpoints involved and their purpose

All changes are **Server Actions** in `app/(app)/app/events/[eventId]/budget/actions.ts`. Each one:
1. calls `requireUser()`;
2. checks that the IDs are UUIDs;
3. validates the input with Zod (`categorySchema` or `expenseSchema`);
4. writes as the user, so RLS, grants and constraints apply;
5. calls `revalidatePath(\`/app/events/${eventId}\`, "layout")`, refreshing the budget page **and** the dashboard card.

| Action | Purpose |
| --- | --- |
| `addSuggestedCategories(eventId)` | Adds the six PRD categories, **skipping any the event already has** (case-insensitive). "Added 6 categories." |
| `createCategory(eventId, prev, formData)` | Adds one category at the end of the list. A duplicate name (Postgres error `23505`) becomes a friendly field error: "You already have a category called “venue”." |
| `renameCategory(eventId, categoryId, prev, formData)` | Updates only the name; the same duplicate handling. |
| `deleteCategory(eventId, categoryId)` | Deletes the category (its expenses go with it by cascade). |
| `addExpense(eventId, categoryId, prev, formData)` | Validates, converts amounts to exact decimal strings, inserts. |
| `updateExpense(eventId, expenseId, prev, formData)` | Same validation; "no row back" means not yours, so a generic error. |
| `deleteExpense(eventId, expenseId)` | Deletes and checks a row actually came back. |

**Server-only data helpers** (`lib/budget.ts`), wrapped in React `cache()`:
- **`getBudget(eventId)`:** categories (by `sort_order`, then `created_at`) and expenses, with amounts converted to whole cents.
- **`getBudgetSummary(eventId)`:** fetches **only** the cost columns and returns totals plus `expenseCount`, for the dashboard.

## 5. Files created or modified and why they are important

### Database
- **`supabase/migrations/20261204002447_budget.sql`:** both tables, the composite foreign key, unique names, money checks, RLS and grants.

### Shared logic (`packages/core/src`)
- **`budget.ts`:**
  - `SUGGESTED_CATEGORIES`.
  - `parseMoneyInput`: turns what people type ("5,000", "$1,234.56", "CA$ 50", ".5") into whole cents, or `null` for empty. Rejects negatives, letters, badly placed commas, more than 2 decimals, and amounts too big for the database.
  - `centsToDecimalString` (cents → "1234.56" for Postgres), `centsToInput` (for edit forms), `dbMoneyToCents` (Postgres → cents, with rounding).
  - `categorySchema` and `expenseSchema` (Zod, with friendly messages).
  - `budgetTotals(categories, expenses)`: per-category and event totals plus the difference.
- **`budget.test.ts`:** 25 unit tests.
- **`index.ts` (modified):** exports the budget module.

### Web app
- **`app/(app)/app/events/[eventId]/budget/page.tsx`:** the Budget page: "Estimated and actual costs for {event}, in Canadian dollars (CA$)."
- **`.../budget/actions.ts`:** the seven Server Actions.
- **`lib/budget.ts`:** `getBudget` and `getBudgetSummary`.
- **`lib/form-state.ts` (new, shared):** the generic `FormState<Values>` and `SimpleResult` types, so every feature's forms use one shape.
- **`components/budget/budget-manager.tsx`:** the main client component: summary, empty state, collapsible categories, expense tables, all dialogs and screen-reader announcements.
- **`components/budget/budget-forms.tsx`:** `CategoryForm` and `ExpenseForm` (with **Delete expense** in edit mode).
- **`components/forms/field.tsx` (modified):** `Field` takes a `prefix`, used to show "CA$" or "US$" inside the money boxes.
- **`app/(app)/app/events/[eventId]/page.tsx` (modified):** the dashboard's Budget card.
- **`components/app-shell/nav-items.ts` and `app-nav.tsx` (modified):** a "Budget" nav item with a wallet icon (Home, Guests, Budget, Event details, Account).

### Tests
- **`tests/integration/budget-rls.int.test.ts`:** 8 database tests.
- **`e2e/budget.spec.ts`:** 2 browser flows, each on desktop and phone.

## 6. Authentication flow step by step

No new login logic. This is how auth applies to budget operations.

**Opening `/app/events/<id>/budget`**
1. **Middleware** verifies and refreshes the session cookie (`getClaims()`). Signed out means `/login?next=…` (confirmed on the live site: a 307 redirect).
2. **The layout** runs `requireUser()` (the authoritative `getUser()`).
3. **The page** runs `getEventOr404(id)`. RLS on `events` turns someone else's event into a 404.
4. `getBudget(event.id)` queries both tables as the user. Postgres checks `is_event_owner(event_id)` on each row, so only the owner's budget comes back.

**Adding an expense**
1. The form posts to `addExpense` through `useActionState`.
2. The action runs `requireUser()`, checks the IDs, and validates with `expenseSchema` (amounts become cents).
3. It inserts as the user. Four layers must all agree:
   - **RLS** `with check (is_event_owner(event_id))`: you own the event.
   - **Column grant:** only the allowed columns are written.
   - **Composite foreign key:** the category belongs to that same event.
   - **Check constraints:** non-empty description, non-negative amounts, `numeric(12,2)` range.
4. **Success:** revalidate; the dialog closes and the totals update. **Failure:** the dialog stays open with the typed values and an error.

## 7. How the feature works from the user's perspective

1. **Dashboard:** the Budget card says "Track estimated and actual costs by category." with a **Set up your budget** link. Once there are expenses it shows **CA$5,000.30** with "Estimated total · CA$5,200.70 actual" and **Open budget**.
2. **Budget page** (nav → Budget): "Budget", with "Estimated and actual costs for Jamie & Ari's Wedding, in Canadian dollars (CA$)."
3. **First visit:** two buttons, **Add suggested categories** (adds Venue, Catering, Cake, Photography, Flowers, Entertainment) and **Add your own category**.
4. **Summary at the top:** **Estimated**, **Actual**, and **Over budget**, **Under budget** or **On budget** with the difference.
5. **Each category** is a card with its name (click to collapse or expand), its subtotal ("Est. CA$0.30 · Actual CA$0.20"), and **Rename** and **Delete** icon buttons.
6. **+ Add expense** opens a dialog: Description, Estimated cost and Actual cost. The money boxes show "CA$" in front and the hint "In Canadian dollars. Leave blank if you don't know yet." Typing "-20" shows "Enter an amount like 1,250.00 (no negative numbers)."
7. **Edit** (pencil next to each expense) opens the same form, pre-filled. **Delete expense** inside it asks "Delete Topper?" with focus starting on Cancel.
8. **Deleting a category** warns: "Delete Cake? This also deletes its 1 expense. It can't be undone."
9. **Duplicate names** are refused: adding "venue" when "Venue" exists shows "You already have a category called “venue”."
10. **Changing the event to US dollars** in Event details changes every label to US$. The numbers stay the same.
11. **Phones:** each category shows its name and buttons on one line and the subtotal underneath; expense amounts appear under the description. Nothing scrolls sideways.

## 8. How the feature works technically

- **Money as whole cents in the app, `numeric(12,2)` in Postgres:**
  - JavaScript numbers are binary floating point: `0.1 + 0.2 === 0.30000000000000004`. Adding **integers** (cents) is exact.
  - `parseMoneyInput` never multiplies a float. It splits "1,234.56" into "1234" and "56" with a regular expression and computes `1234 * 100 + 56` from the strings.
  - Amounts are sent to Postgres as **strings** ("1234.56"), so the exact value is stored.
  - Postgres returns `numeric` as a number or string. `dbMoneyToCents` uses `Math.round(n * 100)` to undo float noise (`0.29 * 100` is `28.999999999999996`).
  - `formatMoney(cents, currency)` from Slice 2 displays it ("CA$1,234.56").
- **Totals are computed in one place** (`budgetTotals`) and used by both the page and the dashboard. Empty amounts count as 0.
- **Server Components read, a client component interacts.** `page.tsx` loads the budget and passes it to `<BudgetManager>`, which computes totals with `useMemo`.
- **Accordion pattern for categories:** each category is a `<section aria-labelledby>` whose `<h2>` contains a `<button aria-expanded>`. The panel uses `hidden`, so collapsed expenses are removed from the accessibility tree and tab order.
- **Phone layout with CSS `order`:** the source order stays logical (name, subtotal, buttons) for screen readers. On phones `flex-wrap` plus `order` puts name and buttons on the first line and the subtotal full-width below; from `sm` up it's one row.
- **Forms** reuse the established pattern: `useActionState`, the server returns `{ status, message, fieldErrors, values }`, and a `key` remount refreshes the form. The duplicate-name error comes from the **database** (unique index), not a separate "does it exist?" query, so there's no race between two tabs.
- **Dialogs** reuse Slice 4's native `<dialog>` and `ConfirmDeleteDialog` unchanged.
- **The dashboard** calls `getBudgetSummary`, which selects only three columns.

## 9. Security considerations implemented

| Risk | What we did |
| --- | --- |
| Reading another user's budget | RLS `select` via `is_event_owner(event_id)`. Tested with two users and signed out. |
| Changing or deleting someone else's budget | RLS on insert, update and delete. Tested: rows unchanged. |
| Filing an expense under another event's category | **Composite foreign key** `(category_id, event_id)`. Tested in both directions (a new expense, and moving an existing one). |
| Moving a category or expense to another event | `event_id` is not in either update grant. Tested. |
| Signed-out access | No grants to `anon`. Confirmed on the live database: "permission denied" for both tables. |
| Negative, huge or malformed amounts | Zod in the app; `>= 0` checks and `numeric(12,2)` range in the database. Tested by inserting bad rows directly. |
| Floating-point rounding errors | Integer cents in the app, exact `numeric` in Postgres, amounts sent as strings. |
| Duplicate category names, including from two tabs at once | A case-insensitive unique index; the error is translated into a friendly message. |
| Orphaned data | Cascades from events to categories to expenses. Tested. |
| Tampered action arguments | UUID checks; "no row back" treated as failure. |
| Leaking database errors | Generic messages to the user. |
| Accidental deletion | Confirmation dialogs that say how many expenses go with a category; focus starts on Cancel. |

## 10. Tests added

**Unit tests (`packages/core/src/budget.test.ts`): 25**
- `parseMoneyInput`:
  - **9 accepted formats:** "1234.56", "1,234.56", "$1,234", "CA$ 50", "US$99.9", " 0.10 ", "0", ".5" and "7.".
  - Spaces only mean "not set" (`null`).
  - **6 rejected:** "-5", "1.234" (3 decimals), "abc", "1,2,3.4.5", "12 34", and "10000000000" (too large for the database).
- **Exactness:** 0.10 + 0.20 adds to exactly 30 cents.
- `centsToDecimalString` and `centsToInput`, including 5 cents → "0.05" and empty for `null`.
- `dbMoneyToCents`: numbers, strings and `null`.
- `categorySchema`: trims, and "Give the category a name." for a blank name.
- `expenseSchema`: amounts become cents, empty is allowed, and friendly errors for a blank description, "-1" and "1.999".
- `budgetTotals`: per-category and event totals, empty values as 0, a category with no expenses, the difference, and all zeros with no expenses.
- `SUGGESTED_CATEGORIES` matches the PRD.

**Database integration tests (`budget-rls.int.test.ts`, local Supabase): 8**
1. The owner can read and update categories and expenses (and `numeric(12,2)` keeps exact cents).
2. Hidden from other users and signed-out visitors.
3. Another user can't add to, change or delete someone else's budget.
4. An expense can't point at another event's category (blocked by RLS for a new row, by the composite foreign key for a move).
5. Duplicate category names (any case) are rejected within an event but allowed across events.
6. Negative amounts, amounts over the limit and empty descriptions are rejected; a third decimal is rounded (1.005 → 1.01).
7. A category or expense can't be moved to another event.
8. Deleting a category deletes its expenses.

**Browser tests (`e2e/budget.spec.ts`), each on desktop and phone**
1. **Full flow:**
   - Sign up, create a CAD event, and follow the dashboard's "Set up your budget" link.
   - Add suggested categories.
   - Add expenses, including **0.10 + 0.20 = 0.30** in Cake.
   - Totals: Estimated CA$5,000.30, Actual CA$5,200.70, **Over budget** CA$200.40.
   - Accessibility checks and **no sideways scrolling**.
   - Validation errors in the dialog.
   - Edit an expense; after a reload it shows **Under budget**.
   - The duplicate "venue" is refused; add "Decor" and rename it "Decorations".
   - Collapse and expand a category.
   - Delete an expense, then a whole category (the dialog says "This also deletes its 1 expense.").
   - The dashboard card shows the new totals.
2. **Currency:** a USD event shows US$1,000.00; switching the event to CAD shows CA$1,000.00 (label only, no conversion).

**Local checks on a throwaway page (deleted afterwards):** totals, accessibility, no sideways scrolling, collapsing, dialogs and focus, on desktop and phone, plus screenshots.

## 11. Bugs encountered

1. **Category names squeezed to one letter on phones** ("C", "P.."). The header row had the name, the subtotal and two icon buttons side by side. The subtotal and buttons don't shrink, so on a 412 px screen the name got whatever was left, sometimes a single character.
2. **OneDrive locked the `.next` folder again** before local test runs (the same `EINVAL … readlink` error as earlier slices).
3. **The migration push said "up to date"** when I went to push it after the merge question: it had already been applied earlier in the session.
4. **The pull request was merged while its checks were still running** (both the PR run and the `main` run were "in progress" when I checked).

## 12. How the bugs were fixed

1. **A wrapping layout with CSS `order`:** the header is `flex flex-wrap`. On phones, the name (`flex-1 min-w-0`) and the buttons share the first line, and the subtotal is `w-full` on the second line. From the `sm` breakpoint the subtotal goes back between them in one row. The HTML order stays name → subtotal → buttons, so screen readers hear it in a sensible order. Verified with screenshots on phone and desktop.
2. **Deleted `.next` before each run.** The lasting fix is still moving the repo out of OneDrive (for example `C:\dev\kims-planner`).
3. **Verified instead of assuming:** `supabase migration list --remote` showed all five migrations applied, and signed-out probes of `budget_categories` and `expenses` were refused with "permission denied" (code 42501).
4. **Checked CI after the fact:** both runs finished green, so nothing broken reached the live site. Branch protection on `main`, requiring the CI check, would make this impossible.

## 13. Key technical decisions and why they were chosen

- **Integer cents in the app, `numeric(12,2)` in the database:** the standard way to keep money exact. Floats are never added; decimals are parsed from strings.
- **A custom money parser instead of `parseFloat`:** `parseFloat("1,234")` is `1`, and `parseFloat("12abc")` is `12`. The parser accepts the formats people actually type and rejects everything else with a clear message.
- **`event_id` on expenses plus a composite foreign key:** keeps RLS identical to every other table (`is_event_owner(event_id)`, no join), and the database itself guarantees the category and the expense belong to the same event.
- **Case-insensitive uniqueness in the database:** one source of truth, no race between tabs, and a friendly message from the `23505` error code.
- **Currency as a label, never converted:** matches the founder's decision. Exchange rates change daily; a budget should keep the numbers people typed.
- **Suggested categories as an explicit button,** not created automatically: someone planning a birthday may not want "Cake" and "Venue", and the empty state explains the choice.
- **Collapsible categories using the accordion pattern** (`h2 > button[aria-expanded]`): well supported by screen readers, and long budgets stay scannable.
- **Delete expense inside the edit dialog,** like guests: fewer buttons per row, fewer accidental deletes, and the table fits phones.
- **Shared `FormState` and `SimpleResult` types** in `lib/form-state.ts`, so later slices' forms follow the same contract.
- **Not adding Slice 9's columns yet** (`source_saved_vendor_id`, `needs_price`): they need the vendor tables, which don't exist yet. Slice 9 will add them in its own migration.

## 14. What I learned from this slice

- **Never do money in floating point.** Parse decimals from strings, add integers, and store exact decimals.
- **Composite foreign keys** can enforce "these two rows belong to the same parent", a rule RLS alone doesn't cover when one user owns several events.
- **Let the database enforce uniqueness** and translate its error, rather than checking first: it's simpler and race-free.
- **CSS `order` with `flex-wrap`** changes the visual layout per screen size without changing the reading order for assistive technology.
- **Reusable pieces pay off:** `is_event_owner`, the dialog, the confirm dialog, `formatMoney` and the form pattern from earlier slices made this slice mostly about the budget itself.
- **Verify the live state** (migrations, permissions, deployments) rather than assuming what happened.
- **Wait for green checks before merging.** Branch protection would enforce it.

## 15. Resume talking points

- Built a budget tracker (Next.js 15, React 19, Supabase) with categories, estimated and actual costs, per-category and event totals, and over or under budget status, in CAD or USD.
- Made money handling exact end to end: a strict input parser, integer-cent arithmetic, and `numeric(12,2)` storage. Covered by 25 unit tests, including the classic 0.1 + 0.2 case.
- Enforced data integrity in PostgreSQL with Row Level Security, column-level grants, a composite foreign key that keeps expenses in their event's categories, and a case-insensitive unique index. Verified with 8 integration tests.
- Built accessible, responsive UI: an accordion pattern for categories, native dialogs with safe focus, a currency prefix on money inputs, and a phone layout that keeps reading order intact.

## 16. Interview talking points

**"How do you handle money?"**
Never as floating-point dollars. The input parser splits the typed text into whole and fractional parts with a regex and builds an integer number of cents, so it never multiplies a float. Totals add integers. Amounts go to Postgres as decimal strings into `numeric(12,2)`, and come back through `Math.round(n * 100)` to undo float noise. A unit test checks 0.10 + 0.20 is exactly 0.30, and a browser test checks it on screen.

**"How do you stop an expense being filed under another event's category?"**
RLS checks that you own the expense's `event_id`, but if you own two events, RLS alone would allow mixing them. So `budget_categories` has `unique (id, event_id)` and `expenses` has a composite foreign key `(category_id, event_id)` referencing it. The database guarantees the pair matches. An integration test tries it both ways.

**"Why check duplicate names in the database instead of the app?"**
A "does it exist?" query followed by an insert has a race: two tabs can both pass the check. A unique index on `(event_id, lower(name))` can't be raced. The action catches error code `23505` and shows "You already have a category called “venue”."

**"Tell me about a layout bug."**
On phones, category names shrank to one letter because the subtotal and buttons don't shrink. I made the header wrap and used CSS `order`: name and buttons on line one, subtotal on line two, one row from the `sm` breakpoint. The HTML order stays name, subtotal, buttons, so screen readers aren't affected. I confirmed it with screenshots at both sizes.

**"How is it accessible?"**
- Categories use the accordion pattern: a heading containing a button with `aria-expanded`, and `hidden` panels.
- Icon buttons have names like "Rename Venue" and "Delete Venue category".
- The currency prefix is `aria-hidden`; the field's hint says the currency in words.
- Dialogs start focus on the first field, or on Cancel for deletes.
- axe (WCAG 2.1 AA) runs in the browser tests.

**"What would you improve?"**
- Reordering categories by drag and drop (`sort_order` is already there).
- Moving an expense to a different category from the edit dialog (the database already allows it within the same event).
- A paid / deposit / balance-due breakdown and payment due dates, which would feed the reminders in Slice 21b.
- Slice 9 adds the "needs a price" highlight when a vendor is confirmed.
