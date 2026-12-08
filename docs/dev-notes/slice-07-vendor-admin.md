# Slice 7: Admin dashboard for vendor profiles (development notes)

**PRD requirement:**
- **VND-4:** the founder can add, edit, hide (unpublish) and delete vendor profiles without touching SQL.

**Shipped:**
- PR #16 (`c1b14ab`, merged as `acb7ef8`): the slice itself. It was merged while the new admin browser test was failing on desktop. That failure turned out to be a real bug in the account menu, from Slice 1 (see sections 11 and 12).
- PR #17 (`c91bd34`, merged as `54ef2f2`): the account menu fix plus a regression check. The `main` run after merging was green: **42 of 42 Playwright tests passed, none skipped.** The Vercel production deploy completed.

**Live:** https://kims-planner-kimberlyb.vercel.app/app/admin/vendors (only for admin accounts; the live database has exactly one admin, set by hand).

---

## 1. Problem it solves

Slice 6 gave everyone a read-only vendor directory, but the only way to add or change a vendor was SQL or the Supabase dashboard. Slice 7 adds an **admin area inside the app**:

- **See every vendor,** including hidden ones, with counts (total, published, hidden).
- **Search and filter** the list by name, city or category, and by status.
- **Publish or hide** a vendor with one click, without deleting it.
- **Add** a vendor with a validated form.
- **Edit** every field of an existing vendor.
- **Delete** a vendor, after a confirmation dialog.

Admins also get shortcuts from the normal directory: an **Edit vendor** link on every profile, and a note when they're looking at a hidden profile.

## 2. User problem or business need

- **Founder:** "I want to add the bakery I met at a bridal show tonight, from my phone, without opening a database tool."
- **Business:** the directory is the source for Premium outreach later (Slices 14 to 16). It has to be easy to keep accurate: new vendors added, closed businesses hidden, typos fixed.
- **Safety:** shared data that every user sees must only be editable by the founder. A regular user must not be able to add, change, hide or delete a vendor, even with a hand-crafted API call.
- **Reversible by default:** hiding a vendor (instead of deleting) keeps their details in case they come back or the hide was a mistake.

## 3. Database tables involved and why they exist

Everything is in `supabase/migrations/20261208014524_vendor_admin.sql`. No new tables.

### `public.profiles.is_admin` (existing, from Slice 1)
Already there since Slice 1, defaulting to `false`. Users can't change it: `profiles` only grants `update (display_name)`. **Admins are made by hand in SQL**, never through the app:

```sql
update public.profiles set is_admin = true where id = '<your user id>';
```

On the live database this was run once, for the founder's account.

### `public.is_admin()` (new function)
- Returns `true` when the signed-in user's profile has `is_admin = true`, otherwise `false` (including "no profile").
- **`security definer`** with `set search_path = ''`, like `is_event_owner()` from Slice 4, so policies can call it without needing extra read rights on `profiles`.
- Can be run by signed-in users only (`revoke execute … from public, anon`).

### `public.vendors` (new policies and grants)

| Policy | For | Rule |
| --- | --- | --- |
| Admins can read every vendor | `select` | `(select public.is_admin())` |
| Admins can add vendors | `insert` | `with check (select public.is_admin())` |
| Admins can update vendors | `update` | `using` and `with check (select public.is_admin())` |
| Admins can delete vendors | `delete` | `using (select public.is_admin())` |

- Policies of the same kind are **OR-ed**, so the Slice 6 "read published vendors" policy still applies to everyone.
- `(select public.is_admin())` is wrapped in a sub-select so Postgres runs it **once per statement**, not once per row.

**Column grants (for `authenticated`):**
- `insert` and `update` only on `business_name, category, city, contact_email, phone, website, description, is_published`.
- `delete` on the table.
- `id`, `created_at` and `updated_at` are never writable by the client.
- The grants alone don't let anyone write: RLS still refuses every write unless `is_admin()` is true.

All the Slice 6 check constraints (http/https websites, email pattern, lengths) still apply to admin writes.

## 4. API endpoints involved and their purpose

**Server Actions** in `app/(app)/app/admin/vendors/actions.ts`. Each one starts with `adminOnly()` (signed in, then `isAdmin()`), and returns "You don't have permission to manage vendors." if that fails.

| Action | Purpose |
| --- | --- |
| `createVendor(prev, formData)` | Validates with `vendorSchema`, inserts, then redirects to `/app/admin/vendors/{id}?created=1`. |
| `updateVendor(vendorId, prev, formData)` | Checks the id is a UUID, validates, updates. Says "Changes saved." or "Changes saved. This vendor is hidden from the directory." |
| `setVendorPublished(vendorId, published)` | The one-click Publish/Hide button. Returns "Bloom Studio is now in the directory." or "… is now hidden." |
| `deleteVendor(vendorId)` | Deletes, then redirects to `/app/admin/vendors?deleted=1`. |

After every change, `revalidatePath` refreshes both `/app/vendors` and `/app/admin/vendors`, so the directory updates straight away.

**Server-only data helpers:**
- `lib/auth.ts`: `isAdmin()` (cached `rpc("is_admin")`), and `requireAdmin()` (calls `requireUser()`, then `notFound()` for non-admins).
- `lib/admin-vendors.ts`: `getAllVendorsForAdmin()` (every vendor, up to 2,000, sorted by name) and `getVendorForAdminOr404(id)`.

## 5. Files created or modified and why they are important

### Database
- **`supabase/migrations/20261208014524_vendor_admin.sql`:** `is_admin()`, four admin policies and the column grants.

### Shared logic (`packages/core/src`)
- **`vendors.ts`:**
  - `VendorFormValues`, `EMPTY_VENDOR_FORM`.
  - `vendorSchema`: name, category and city required; optional email, phone and description; a bare website (`bloom.example.com`) gets `https://` added; only http(s) websites with a dot in the host are accepted; empty optional fields become `null`.
  - `VendorRow`, `vendorToRow`, `vendorToFormValues`: convert between the form and database rows.
- **`guests.ts`:** `isValidPhone` is now exported, so guests and vendors share one phone rule.
- **`vendors.test.ts`:** 6 new unit tests.

### Web app
- **`app/(app)/app/admin/layout.tsx`:** calls `requireAdmin()` for the whole admin area.
- **`app/(app)/app/admin/vendors/page.tsx`:** the vendor list, with a "The vendor was deleted." message after `?deleted=1`.
- **`app/(app)/app/admin/vendors/new/page.tsx`:** the Add vendor form.
- **`app/(app)/app/admin/vendors/[vendorId]/page.tsx`:** the Edit form, a "Vendor added. It's now in the directory." message after `?created=1`, and a "View in the directory" link.
- **`app/(app)/app/admin/vendors/actions.ts`:** the four Server Actions.
- **`components/admin/vendor-form.tsx`:** the shared add/edit form (`useActionState`, field errors, Published checkbox).
- **`components/admin/edit-vendor.tsx`:** the edit form plus the Delete button and `ConfirmDeleteDialog`.
- **`components/admin/admin-vendor-table.tsx`:** counts, search, status filter, and optimistic Publish/Hide buttons.
- **`lib/admin-vendors.ts`, `lib/auth.ts`:** the data and admin helpers.
- **`lib/vendors.ts`:** profiles now also select `is_published` (for the admin note).
- **`components/vendors/vendor-profile.tsx`, `app/(app)/app/vendors/[vendorId]/page.tsx`:** the Edit vendor link and hidden-profile note for admins.
- **Navigation:** `nav-items.ts` (`buildNavItems(eventId, { isAdmin })` adds a desktop-only "Vendor admin" item), `app-nav.tsx` (an admin icon), `app/(app)/app/layout.tsx` and `app-shell.tsx` (pass `isAdmin` down), `user-menu.tsx` (a "Vendor admin" link).
- **`components/app-shell/user-menu.tsx` (rewritten in PR #17):** now a client component that closes itself (section 12).

### Tests
- **`tests/integration/admin-vendors-rls.int.test.ts`:** 6 database tests.
- **`e2e/admin-vendors.spec.ts`:** 3 browser tests, each on desktop and phone, plus the menu regression check added in PR #17.

## 6. Authentication flow step by step

**An admin opening `/app/admin/vendors`**
1. **Middleware** verifies the session cookie. Signed out means `/login?next=%2Fapp%2Fadmin%2Fvendors` (confirmed on the live site: a 307 redirect).
2. **The app layout** runs `requireUser()` and `isAdmin()`, so the nav and user menu show "Vendor admin".
3. **The admin layout** runs `requireAdmin()`. Non-admins get a **404**, not "forbidden", so the admin area's existence isn't revealed.
4. **The page** selects vendors as the signed-in user. RLS returns hidden vendors only because `is_admin()` is true.

**An admin saving a change**
1. The Server Action runs `adminOnly()`: `requireUser()`, then `isAdmin()`.
2. `vendorSchema` validates the form.
3. The update runs **as the user**, not with the service role. Postgres checks the column grant, then the RLS policy calls `is_admin()` again.
4. The check constraints validate the data one last time.

So there are three layers: the page (404), the action (permission message), and the database (RLS). Even if the first two had a bug, the database would still refuse a non-admin write.

**A regular user** can't see the "Vendor admin" link, gets a 404 at `/app/admin/vendors` and `/app/admin/vendors/new`, and has every insert, update and delete refused by the database.

## 7. How the feature works from the user's perspective

1. **Finding it:** admins see **Vendor admin** in the side menu on laptops and in the account menu (top right) on every screen size.
2. **The list:** "Vendor admin", a count line ("31 vendors · 30 published · 1 hidden"), an **Add vendor** button, a **Search** box (name, city or category; "montreal" finds "Montréal") and a **Status** filter (All, Published, Hidden).
3. **Each row:** name (links to edit), category, city, a Published or Hidden badge, and a **Hide** or **Publish** button. The badge changes instantly and the change is announced ("Bloom Studio is now in the directory.").
4. **Add vendor:** business name, category, city, and optional contact email, phone, website and description; **Published** is ticked by default. Missing fields show friendly errors ("Enter the business name.", "Choose a category.", "Enter the city."). After saving: "Vendor added. It's now in the directory."
5. **Edit:** the same form, filled in. Saving says "Changes saved." (or that the vendor is now hidden). **View in the directory** opens the public profile.
6. **Delete:** **Delete vendor** opens a confirmation dialog with Cancel focused first. Confirming returns to the list with "The vendor was deleted."
7. **From the directory:** every profile has an **Edit vendor** link for admins. A hidden profile shows "This profile is hidden from the directory. Only admins can see this page."

## 8. How the feature works technically

- **Admin area under `/app/admin/…`** instead of the plan's `/admin/…`: it reuses the existing middleware protection, the app layout (header, nav, user menu) and the same session handling, with no second set of layouts.
- **One cached admin check per request:** `isAdmin` uses React `cache()`, so the layout, page and nav share one `rpc("is_admin")` call.
- **Forms:** `useActionState` with a `key={JSON.stringify(state)}` remount, so returned values and errors refill the form, the same pattern as guests and events.
- **Validation shared with the database's rules:** `vendorSchema` matches the Slice 6 check constraints (lengths, email, http(s) websites), so users see friendly messages instead of database errors.
- **Website tidying:** `bloom.example.com` becomes `https://bloom.example.com`; a host without a dot (`localhost`, `bloom`) is rejected as probably a typo.
- **Optimistic Publish/Hide:** `useOptimistic` flips the badge and counts instantly. If the server refuses, React rolls the change back and an error appears.
- **Client-side list filtering:** the admin list is small (up to 2,000 rows), so search and status filtering run in the browser with no extra queries. Accents are stripped with `normalize("NFD")` so "montreal" matches "Montréal".
- **Redirects after create and delete** (`?created=1`, `?deleted=1`): the next page shows the success message, and refreshing doesn't repeat the action.
- **Account menu (PR #17):** `UserMenu` is now a client component. It closes on any page change (`usePathname` in a `useEffect`), on a link click, on a click outside it (a `pointerdown` listener), and on Escape (returning focus to the menu button). It's still built on `<details>`, so it opens without JavaScript.

## 9. Security considerations implemented

| Risk | What we did |
| --- | --- |
| Regular users changing vendors | RLS write policies need `is_admin()`. Tested: insert errors; update and delete change nothing. |
| Users making themselves admin | `profiles` only grants `update (display_name)`. Tested: the update errors and `is_admin` stays false. |
| Signed-out visitors checking admin status | `is_admin()` can't be run by `anon`. Tested. |
| Discovering the admin area | Non-admins get a 404, not "forbidden". |
| Bypassing the page by calling a Server Action directly | Every action runs `adminOnly()` first, and RLS refuses the write anyway. |
| Setting ids or timestamps | Column grants leave out `id`, `created_at` and `updated_at`. Tested: both are refused. |
| `javascript:` websites from an admin form | `vendorSchema` only allows http(s), and the database check still applies. Tested at the database. |
| Unsafe ids in URLs or actions | Ids are checked as UUIDs before querying; unknown ids are a 404. |
| Admin data leaking into search | `search_vendors` still filters `is_published`, so hidden vendors never appear in the directory, even for admins. Tested. |
| Accidental deletes | Confirmation dialog with Cancel focused; hiding is the one-click option instead. |
| Admin flag in client code | The browser never decides: `isAdmin` runs on the server and the database checks it again. |

## 10. Tests added

**Unit tests (`packages/core/src/vendors.test.ts`): 6 new (core now has 129)**
1. Tidies values and adds `https://` to a bare website.
2. Only needs name, category and city; empty optional fields become `null`.
3. Keeps an existing http(s) scheme and path.
4. A friendly error for each field.
5. Rejects unsafe or incomplete websites (`javascript:`, `ftp:`, no dot in the host).
6. Converts between the form and database rows.

**Database integration tests (`admin-vendors-rls.int.test.ts`, local Supabase): 6**
1. `is_admin()` is true for the admin, false for a regular user, and refused for signed-out visitors.
2. Users can't make themselves admin.
3. Admins can add a hidden vendor that only admins can read; `search_vendors` still hides it.
4. Admins can publish, edit and delete; once published, everyone can see it.
5. Regular users can't add, change, publish or delete vendors.
6. The database still validates admin input, and refuses client-set ids and timestamps.

**Browser tests (`e2e/admin-vendors.spec.ts`), each on desktop and phone**
1. **Regular users:** no "Vendor admin" link in the account menu; `/app/admin/vendors` and `/app/admin/vendors/new` are 404.
2. **Full admin flow:**
   - Open Vendor admin from the account menu, then check the menu has closed (the PR #17 regression check).
   - Counts and an accessibility check.
   - Add: validation errors first, then a valid vendor with a bare website; the "Vendor added" message.
   - It appears in the directory search straight away, with a `mailto:` link and `https://bloom.example.com`.
   - Edit vendor from the profile: change the city and hide it; the change survives a reload.
   - Hidden vendors leave the directory; the admin can still open the profile and sees the hidden note.
   - Publish again from the list with the Status filter; the announcement; it survives a reload; no sideways scrolling; accessibility.
   - Delete with confirmation (Cancel focused); "The vendor was deleted."; the edit page is now a 404.
3. **Signed out:** `/app/admin/vendors` redirects to `/login?next=%2Fapp%2Fadmin%2Fvendors`.

**Local check on a throwaway page (deleted afterwards), for PR #17:** on desktop and phone, the account menu closes on a click outside, on Escape (with focus back on the menu button), and after choosing a link, and the button underneath can then be clicked.

## 11. Bugs encountered

1. **My shell edits didn't match:** replacing code with inline `node -e` scripts failed because of escaping, the same problem as Slice 6.
2. **"I can't edit the vendors":** you'd made your account an admin on the live site, but the admin page only showed the read-only directory.
3. **CI failed after merging PR #16:** on desktop only, the admin test couldn't click **Add vendor**. Playwright reported that "Account settings … from `<header>` subtree intercepts pointer events".
4. **A stuck dev server on port 3000:** a Next.js process from earlier in the session returned 500 errors after I cleared `.next`.
5. **OneDrive broke the build:** `npm run build` failed with `EINVAL: invalid argument, readlink '…\.next\…'`, so the local check couldn't start.
6. **My throwaway test page didn't build:** "Event handlers cannot be passed to Client Component props", because I'd put an `onClick` in a server page.

## 12. How the bugs were fixed

1. **Used the editor** for code changes instead of shell scripts.
2. **Nothing was wrong with the account:** Slice 7 wasn't committed or deployed yet, so the live site was still running Slice 6. After "Commit and push" and the merge, the admin pages went live.
3. **A real bug from Slice 1, found by the new test.** The account menu is a `<details>` element in the header. Next.js navigates client-side, so the header (and the open menu) stays on screen, covering the top of the next page. Before Slice 7 no link in the menu stayed inside the app long enough to notice. The fix (PR #17): `UserMenu` became a client component that closes on any page change, on a link click, on a click outside it, and on Escape. The admin test now checks that the menu is closed after opening Vendor admin. This was only visible on desktop because on phones the "Add vendor" button sits below the menu.
4. **Asked first, then stopped it.** The process was this project's server, started earlier in the session; you said "Yes, stop it".
5. **Deleted `.next` completely** with PowerShell's `Remove-Item -Recurse -Force` (more reliable on OneDrive than `rm -rf`) right before every build. The lasting fix is still moving the repo out of OneDrive.
6. **Added `"use client"`** to the throwaway page. It passed on desktop and phone, and was then deleted.

## 13. Key technical decisions and why they were chosen

- **`/app/admin/vendors` instead of `/admin/vendors`:** reuses the app's middleware, layout and nav, and keeps everything private under one protected path.
- **Admins set by hand in SQL:** there's one admin (the founder). An "make admin" screen would be a high-value target for very little benefit.
- **Admin writes run as the user, not the service role:** RLS stays in charge. A service-role key in Server Actions would bypass every database check if an action had a bug.
- **Three layers (page, action, database):** the page and action give clear messages; the database is the guarantee.
- **404 for non-admins:** the same rule as other users' events, never reveal what exists.
- **Column grants plus RLS:** RLS decides *who* can write, grants decide *which columns*. Ids and timestamps stay server-controlled.
- **Hide before delete:** hiding is one click and reversible; deleting needs a confirmation.
- **Directory search keeps hiding unpublished vendors, even for admins:** the directory shows what users see; the admin list is where hidden vendors are managed.
- **Client-side filtering on the admin list:** small data, instant results, no extra queries.
- **Fix the menu for everyone, not just the test:** the bug affected any user who opened Account settings from the menu on a laptop, so the menu was fixed instead of changing the test to close it.

## 14. What I learned from this slice

- **Multiple RLS policies of the same kind are OR-ed:** adding admin policies doesn't weaken the existing published-only rule for everyone else.
- **`security definer` helper functions** keep policies short and avoid giving users read access to other tables.
- **Wrapping a function in `(select …)` in a policy** makes Postgres evaluate it once per statement instead of per row.
- **Client-side navigation keeps the layout mounted:** anything open in a shared header (menus, popovers) has to close itself when the page changes.
- **A new test can find an old bug:** the account menu bug had been there since Slice 1; the admin test was the first to click something underneath it on desktop.
- **Code isn't live until it's deployed:** "it doesn't work" can just mean the branch isn't merged yet.
- **Green checks before merging** would have stopped both PR #16 and PR #17 from being merged early. Branch protection would make that automatic.

## 15. Resume talking points

- Built an admin dashboard (Next.js 15 Server Components and Server Actions, Supabase) for managing a shared vendor directory: create, edit, publish/hide and delete, with optimistic updates and accessible forms.
- Designed role-based access with PostgreSQL Row Level Security: a `security definer` `is_admin()` helper, admin-only write policies, and column-level grants, enforced in the database rather than only in the UI.
- Applied defence in depth: 404s for non-admins, permission checks in every Server Action, and database policies, backed by 6 integration tests and end-to-end flows on desktop and mobile.
- Found and fixed a long-standing navigation bug (a header menu staying open across client-side navigation and blocking clicks) that a new end-to-end test exposed, and added a regression test.

## 16. Interview talking points

**"How do you make sure only admins can edit vendors?"**
In the database. `vendors` has RLS write policies that call `is_admin()`, a `security definer` function that reads the caller's `profiles.is_admin`. Users can't change that flag, because `profiles` only grants update on `display_name`. The admin pages return 404 for non-admins and every Server Action checks first, but those are for a good experience. Even a hand-crafted API call from a regular user is refused by Postgres, and integration tests prove it.

**"Why not use the service role key for admin actions?"**
The service role bypasses RLS. If an action had a bug, for example a missing admin check, a service-role write would succeed for anyone. Running the write as the signed-in user means the database makes the final decision.

**"Why return 404 instead of 403?"**
A 403 confirms the page exists and is worth attacking. A 404 looks the same as a URL that doesn't exist. It's the same rule as other users' events and hidden vendor profiles.

**"Tell me about a bug."**
After merging, the admin browser test failed only on desktop: it couldn't click "Add vendor" because the header's account menu was covering it. The menu is a `<details>` element; Next.js keeps the layout mounted during client-side navigation, so the menu stayed open on the new page. It had been there since Slice 1, but nothing had clicked underneath it before. I fixed the menu instead of the test: it now closes on navigation, link clicks, outside clicks and Escape, and the test asserts it's closed.

**"How did you handle publish and hide?"**
A Hide/Publish button per row using `useOptimistic`, so the badge and counts change instantly. The Server Action confirms it and a status message is announced for screen readers. If the server refuses, React rolls the change back and an error shows. Hiding is the reversible option; delete needs a confirmation dialog.

**"What would you improve?"**
- Image uploads for vendor profiles.
- An audit log of who changed which vendor and when.
- Bulk import from a spreadsheet.
- Server-side paging for the admin list once vendors pass a few thousand.
- Branch protection on `main` so a red check can't be merged.
