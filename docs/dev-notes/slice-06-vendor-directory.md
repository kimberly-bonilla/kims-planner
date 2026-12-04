# Slice 6: Vendor directory, read-only (development notes)

**PRD requirements:**
- **VND-1:** a searchable vendor directory with the ten categories (bakers, photographers, florists, makeup artists, hairstylists, DJs, caterers, venues, decorators, transportation), filtered by category and city.
- **VND-2:** a profile page per vendor with business information, contact details, website and description.

**Shipped:**
- PR #13 (`dba10be`, merged as `1660e60`): the slice itself. It was merged while one new browser test was failing (a test bug, see sections 11 and 12).
- PR #14 (`b93486b`, merged as `0722db1`): the test fixes. Its checks were green before merging: **36 of 36 Playwright tests passed, none flaky or skipped.** The `main` run after merging was green too.

**Live:** https://kims-planner-kimberlyb.vercel.app (the live database holds the 30 fictional sample vendors, loaded on request).

---

## 1. Problem it solves

Finding vendors is the start of the PRD's premium flow, and one of the hardest parts of planning: couples search across Instagram, Google and word of mouth, with no single place to compare. Slice 6 adds a **vendor directory** inside the app:

- **Browse** every published vendor, 24 per page.
- **Filter** by category (ten chips) and by city.
- **Search** by name or keyword ("gluten free", "drone", "rooftop").
- **Open a profile** with the description and tap-to-contact email, phone and website.

It's read-only on purpose. Saving favourites and tracking status come in Slice 8, the admin dashboard for adding vendors in Slice 7, and AI outreach to many vendors at once in Slices 14 to 16.

## 2. User problem or business need

- **User:** "I need a baker in Toronto who does gluten-free tastings. Show me who's out there and how to reach them."
- **Business:** the directory is the source for everything Premium does later. Outreach needs vendors with contact emails, comparison needs vendors to compare, and Confirm Vendor needs a vendor to confirm. A good directory is also the free feature that shows people what Premium could do with these vendors.
- **Trust:** vendor data is shared by all users, so no user can be allowed to change it. Only published profiles should ever be visible.
- **Shareable results:** a couple planning together should be able to send each other "Bakers in Toronto" as a link.

## 3. Database tables involved and why they exist

Everything is in `supabase/migrations/20261204022026_vendors.sql`.

### `pg_trgm` extension
Installed into the `extensions` schema. It adds **trigram indexes**, which make `ILIKE '%word%'` (substring) searches fast.

### `vendor_category` (new enum)
The ten PRD categories in display order. An unknown category can't be stored.

### `public.vendors` (new table)
Unlike guests and budgets, vendors **don't belong to a user or event**. They're shared directory data.

| Column | Rule | Why |
| --- | --- | --- |
| `id` | uuid, generated | Unguessable profile URLs. |
| `business_name` | 1 to 120 characters | Required. |
| `category` | `vendor_category` | VND-1. |
| `city` | 1 to 80 characters | For the city filter. |
| `contact_email` | optional, ≤ 254, `x@y.z` pattern | Used by outreach later (Slice 16). |
| `phone` | optional, ≤ 40 | International formats vary. |
| `website` | optional, ≤ 300, **must start with `http://` or `https://`** | A profile can never carry a `javascript:` link. |
| `description` | optional, ≤ 2,000 | Shown on cards (3 lines) and in full on the profile. |
| `is_published` | default true | Lets the admin (Slice 7) hide a profile without deleting it. |
| `created_at`, `updated_at` | timestamps | `updated_at` kept by the shared trigger. |

**Indexes:**
- `(category, lower(city))` and `(lower(city))` for the filters.
- A **GIN trigram index** on `business_name || ' ' || coalesce(description, '')`, the exact text the search scans.

**Row Level Security:**
- One policy: signed-in users can `select` rows where `is_published` is true.
- `revoke all` from `anon` and `authenticated`, then `grant select` to `authenticated` only.
- **No insert, update or delete for anyone using the app.** Vendors are added through the service role (seed data now, the admin dashboard in Slice 7).

### `public.search_vendors(search_text, category_filter, city_filter, page_size, page_offset)` (new function)
- **`security invoker`:** runs with the caller's permissions, so RLS still applies.
- **`set search_path = ''`:** fully qualified names, so it can't be hijacked.
- **Search rules:**
  - The text is split into words. **Every** word must appear somewhere in the name or description (any order, any case).
  - `%`, `_` and `\` are escaped, so they're searched for literally instead of acting as wildcards.
  - The text is cut to 100 characters.
- **Filters:** category (enum) and city (case-insensitive exact match).
- **Order:** by lower-cased business name, then id (stable paging).
- **Paging:** `page_size` limited to 1 to 100; returns `count(*) over ()` as `total_count` so one call gives both the page and the total.
- Can be run by signed-in users only (`revoke … from public, anon`).

### `public.vendor_cities()` (new function)
Distinct cities with at least one published vendor, for the City list. Also `security invoker`, signed-in only.

### `supabase/seed.sql` (sample data)
- **30 fictional vendors:** 3 per category, in Toronto, Vancouver and Chicago. Emails and websites use `example.com` (reserved for testing), and phone numbers use the fictional 555-01xx range.
- **One unpublished vendor** ("Hidden Draft Bakery"), so tests can prove unpublished profiles stay hidden.
- Seed files only load into **local and CI** databases. At your request, the 30 published samples were also loaded into the live database (see section 11).

## 4. API endpoints involved and their purpose

No Server Actions this slice: the directory is read-only. Reads happen in **Server Components** through server-only helpers in `lib/vendors.ts`:

| Helper | Purpose |
| --- | --- |
| `searchVendors(search)` | Calls `rpc("search_vendors", …)` with the parsed filters and page offset. Returns `{ vendors, total }`. |
| `getVendorCities()` | Calls `rpc("vendor_cities")` for the City list. Wrapped in React `cache()`. |
| `getVendorOr404(id)` | Checks the id is a UUID, selects the profile; no row (unknown **or unpublished**) means `notFound()`. Wrapped in `cache()`, so `generateMetadata` and the page share one query. |

**Why an RPC function instead of PostgREST filters:** combining "name OR description" with several words would mean building a filter string like `or=(business_name.ilike.*cake*,…)`. User text inside that string could break or change the filter. A database function receives the text as a **parameter**, never as query syntax.

## 5. Files created or modified and why they are important

### Database
- **`supabase/migrations/20261204022026_vendors.sql`:** extension, enum, table, checks, indexes, RLS, grants and both functions.
- **`supabase/seed.sql`:** 30 sample vendors plus one unpublished.

### Shared logic (`packages/core/src`)
- **`vendors.ts`:**
  - `VENDOR_CATEGORIES` with plural and singular labels; `vendorCategoryLabel`.
  - `VENDOR_PAGE_SIZE` (24).
  - `parseVendorSearch(params)`: reads `?q=&category=&city=&page=` and **never throws**. An unknown category, `page=abc` or `page=0` falls back to the default.
  - `vendorSearchHref(current, changes)`: builds directory links, keeps other filters, returns to page 1 when a filter changes, and leaves defaults out of the URL.
  - `vendorSearchTitle` ("Bakers in Toronto"), `vendorResultsSummary` ("3 vendors matching “cake”"), `hasVendorFilters`.
  - `safeWebsiteUrl`, `websiteLabel`, `phoneHref`.
- **`vendors.test.ts`:** 17 unit tests.
- **`index.ts` (modified):** exports the module.

### Web app
- **`app/(app)/app/vendors/page.tsx`:** the directory page. Parses the URL, loads results and cities in parallel, and sets a title like "Bakers in Toronto · Vendor directory".
- **`app/(app)/app/vendors/[vendorId]/page.tsx`:** the profile page. Rebuilds the "Back to vendors" link from the `from` value.
- **`lib/vendors.ts`:** the three data helpers.
- **`components/vendors/vendor-directory.tsx`:** results heading, count (a status region), card grid, empty states, Clear filters and pagination.
- **`components/vendors/vendor-filters.tsx`:** the Search and City form (client component).
- **`components/vendors/category-chips.tsx`:** the category links.
- **`components/vendors/vendor-card.tsx`:** one card with a single stretched link.
- **`components/vendors/vendor-profile.tsx`:** the profile with lace borders and contact links.
- **`components/app-shell/nav-items.ts` and `app-nav.tsx` (modified):** a Vendors item with a storefront icon (shown even before an event exists), and a `desktopOnly` flag so Account leaves the phone tab bar.

### Tests
- **`tests/integration/vendors-rls.int.test.ts`:** 9 database tests.
- **`e2e/vendors.spec.ts`:** 3 browser tests, each on desktop and phone.
- **`e2e/guests.spec.ts` (modified in PR #14):** fixed a flaky reload (section 12).

## 6. Authentication flow step by step

No new login logic. This is how auth applies to the directory.

**Opening `/app/vendors?category=bakers`**
1. **Middleware** verifies the session cookie (`getClaims()`). Signed out means `/login?next=%2Fapp%2Fvendors` (confirmed on the live site: a 307 redirect).
2. **The layout** runs `requireUser()` (the authoritative `getUser()`).
3. **The page** parses the URL with `parseVendorSearch` and calls `search_vendors` as the signed-in user.
4. Postgres checks: the user may execute the function (signed-in only), may `select` from `vendors` (grant), and RLS keeps only `is_published` rows.

**Opening a profile**
1. Same middleware and layout checks.
2. `getVendorOr404` rejects a non-UUID id before querying.
3. The `select` runs as the user. RLS hides unpublished vendors, so they're a 404, the same as an id that doesn't exist. The app never reveals that an unpublished profile exists.

**Signed-out access through the API** (bypassing the website) is refused too: `anon` has no grants on the table or the functions.

## 7. How the feature works from the user's perspective

1. **Vendors** is in the side menu on laptops and the tab bar on phones, even before creating an event.
2. **Vendor directory:** "Find bakers, photographers, florists and more for your event."
3. **Search box and City list,** applied with the **Search** button.
4. **Category chips** (All, Bakers, Photographers, …). On phones they scroll sideways.
5. **Results:** a heading ("Bakers in Toronto"), a count ("1 vendor"), and cards showing "Baker · Toronto", the business name and a 3-line description. The whole card is clickable.
6. **24 per page,** with **Previous page**, "Page 1 of 2" and **Next page**.
7. **Nothing found:** "No vendors match your search. Try another word, a different city, or a different category." with **Clear filters**.
8. **Empty directory** (the live site before vendors were loaded): "The vendor directory is being filled in. Check back soon…"
9. **Profile:** "Baker · Toronto", the name, the full description, and a Contact section with the email (opens your mail app), phone (calls on a phone) and website (opens in a new tab).
10. **Back to vendors** returns to the exact search you came from, and the browser's back button works throughout.

## 8. How the feature works technically

- **The URL is the state.** Filters live in `?q=&category=&city=&page=`. The Server Component reads them, so results are shareable, bookmarkable and work with the back button, with no client-side state to keep in sync.
- **Lenient URL parsing** (`parseVendorSearch`): Zod with `.catch()` on each field, so a hand-edited or old link shows a sensible page instead of an error.
- **Tidy links** (`vendorSearchHref`): one function builds every link (chips, pagination, Clear, Back), so they all keep the other filters and reset to page 1 when a filter changes.
- **Progressive enhancement:**
  - The Search form is a real `<form method="get" action="/app/vendors">`, so it works without JavaScript.
  - With JavaScript, `onSubmit` builds a clean URL with `vendorSearchHref` (no empty `?q=&city=`) and navigates client-side inside `useTransition` (the button shows "Searching…").
  - Category chips are plain `<Link>`s.
- **One query per page:** `search_vendors` returns the page and `total_count` (a window function) together.
- **Stretched-link cards:** the heading's link has an `::after` covering the whole card. One link per card means one tab stop and one clear accessible name; the card shows a focus ring using `has-[a:focus-visible]`.
- **"Back to results" without trusting input:** cards link to `/app/vendors/<id>?from=<current query>`. The profile re-parses `from` with `parseVendorSearch` and rebuilds the link with `vendorSearchHref`, so the result is **always** a `/app/vendors…` URL. `from=https://evil.example.com` just becomes `/app/vendors`.
- **Core stays platform-neutral:** `packages/core` has no DOM or Node types (the Expo app will share it), so `vendorSearchHref` uses `encodeURIComponent` and `safeWebsiteUrl` uses a regex instead of `URL` and `URLSearchParams`.
- **Five phone tabs:** Account is `desktopOnly` when an event exists, because the user menu already has "Account settings".

## 9. Security considerations implemented

| Risk | What we did |
| --- | --- |
| Users adding, editing or deleting vendors | No insert, update or delete grants; only `select`. Tested: the insert errors, and the update and delete change nothing. |
| Seeing unpublished profiles | RLS `using (is_published)`, plus the same check inside `search_vendors`. Tested by id and by search. Unpublished is a 404. |
| Signed-out access | No grants for `anon` on the table or the functions. Tested (permission denied, 42501). |
| Filter or SQL injection through search text | Text is a function **parameter**, never spliced into SQL or PostgREST filter strings. |
| `%` and `_` acting as wildcards | Escaped in `search_vendors`. Tested: "1%0" and "___" match nothing. |
| `javascript:` or `data:` website links | A database check (http/https only), plus `safeWebsiteUrl` before rendering. Tested both. |
| Open redirect through "Back to vendors" | `from` is re-parsed and rebuilt, so it can only produce `/app/vendors…`. Tested with `https://evil.example.com`. |
| Tab-nabbing from vendor websites | `target="_blank"` with `rel="noopener noreferrer"`. |
| Expensive queries | `page_size` limited to 100; search text cut to 100 characters; trigram and filter indexes. |
| Search-path hijacking | `set search_path = ''` on both functions. |
| Malformed URLs crashing the page | `parseVendorSearch` never throws; ids are checked as UUIDs before querying. |
| Fake vendors contacting real people | Sample emails use `example.com`, which is reserved and never delivered; phone numbers use the fictional 555-01xx range. |

## 10. Tests added

**Unit tests (`packages/core/src/vendors.test.ts`): 17**
- The ten categories in PRD order; plural and singular labels.
- `parseVendorSearch`:
  - Defaults.
  - Trimming and collapsing spaces.
  - Unknown category, `page=abc`, `0`, `2.5` and `999999` fall back to defaults.
  - Repeated parameters use the first value; long text is cut to 100 characters.
- `vendorSearchHref`:
  - Defaults are left out.
  - Changing a filter resets to page 1; pagination keeps the filters.
  - Safe encoding ("sugar & lace", "Montréal"); clearing a filter.
- Titles ("All vendors", "Bakers", "Vendors in Toronto", "Florists in Chicago"), result counts, and `hasVendorFilters`.
- `safeWebsiteUrl` rejects `javascript:`, `data:`, junk and `null`; `websiteLabel`; `phoneHref` with and without `+`.

**Database integration tests (`vendors-rls.int.test.ts`, local Supabase): 9**
Each run creates its own vendors containing a random tag, so searches never match the seed data.
1. Signed-in users see published vendors only.
2. Signed-out visitors can't read the table or run either function.
3. Users can't insert, update or delete vendors.
4. Search covers name and description, needs every word, and ignores case and order.
5. Category and city filters work; unpublished vendors never appear.
6. `%` and `_` are literal characters.
7. Paging and the total count; sorted by name.
8. `vendor_cities` lists cities with published vendors.
9. The database rejects bad data (empty name, unknown category, a `javascript:` website, a bad email).

**Browser tests (`e2e/vendors.spec.ts`), each on desktop and phone**
1. **Full flow:**
   - Sign up; Vendors is in the nav with no event.
   - 30 vendors, 24 cards, accessibility check, no sideways scrolling.
   - Next page: "Page 2 of 2", 6 cards.
   - The Bakers chip (`aria-current`), 3 results, and the hidden bakery never shown.
   - City Toronto, then "Bakers in Toronto", 1 vendor.
   - The browser back button restores the previous filters.
   - The "gluten free" search, with extra spaces tidied.
   - The profile: heading, category and city, `mailto:`, `tel:`, and the website link (`target`, `rel`, "opens in a new tab"), page title, accessibility, no sideways scrolling.
   - "Back to vendors" restores the search.
   - No results, then Clear filters.
2. **Bad links:** unknown and malformed vendor ids are 404; `?category=plumbers&page=abc` still shows all 30; a crafted `from` can't change where "Back to vendors" goes.
3. **Signed out:** `/app/vendors` redirects to `/login?next=%2Fapp%2Fvendors`.

**Local checks on a throwaway page (deleted afterwards):** directory, filtered, empty and profile views on desktop and phone, covering accessibility, no sideways scrolling, a card focus ring, and the five phone tabs. I also reviewed screenshots.

## 11. Bugs encountered

1. **Core wouldn't type-check:** `URL` and `URLSearchParams` don't exist in `packages/core`, which deliberately has no browser or Node typings.
2. **Supabase `rpc()` types:** `.returns<T[]>()` on an RPC call was rejected ("Cannot cast single object to array type"), because there are no generated database types yet.
3. **TypeScript rejected the test's mixed rows** (some with `is_published`, some without), the same issue as Slice 4.
4. **The phone search placeholder was cut off** ("…e.g. buttercre").
5. **A stuck dev server on port 3000:** a leftover Next.js process from an earlier run stopped responding once I cleared `.next`, and Playwright timed out waiting.
6. **OneDrive locked build files** (`EBUSY … resource busy or locked`) during a dev-mode test run, failing 7 tests that had nothing to do with this slice.
7. **The live directory looked empty:** you checked Supabase and found the `vendors` table empty after the migration.
8. **CI failed after merging PR #13:** the new "crafted from" browser test failed on desktop and phone ("Back to vendors" link not found).
9. **A flaky guest test** (from Slice 4) failed once and passed on retry: after changing an RSVP and reloading, it sometimes still showed Pending.
10. **My own regex broke going through the shell:** applying the test fix with an inline `node -e` script stripped the backslashes from the URL regex, turning it into a `//` comment.

## 12. How the bugs were fixed

1. **Plain JavaScript instead:** `encodeURIComponent` to build query strings, and a regex for website validation (the same rule as the database check). Test expectations were updated (`%20` for spaces; no trailing slash added).
2. **Cast the RPC result** to the known row type, with a comment explaining why (no generated types yet).
3. **Typed the test rows** as `({ key: string } & Record<string, unknown>)[]`.
4. **Shortened it** to "Name or keyword, e.g. buttercream".
5. **Identified the process first** (its command line showed it was this project's Next.js server, started earlier in the session), then stopped it.
6. **Ran the tests against a production build** (`npm run build` then `CI=1 npx playwright test`), as CI does: 10 passed, 26 gated tests skipped. The lasting fix is still moving the repo out of OneDrive.
7. **Expected behaviour, explained:** seed files only load into local and CI databases. At your request I loaded the 30 published samples into the live database with `supabase db query --remote`: I checked the table was empty first, loaded only the published ones, then confirmed 3 per category in 3 cities.
8. **A test timing bug, not an app bug.** After clicking a card, the test read `page.url()` before the client-side navigation finished, so it added the crafted `from` to the **directory** URL instead of the profile URL. The fix: `await expect(page).toHaveURL(/\/app\/vendors\/[0-9a-f-]{36}\?from=/)` before reading the address. The app itself was working on the live site throughout.
9. **Wait for the save, not the screen.** The totals update optimistically (instantly), so reloading straight away could happen before the Server Action finished saving. The test now waits for the "Amara Okafor is now declined." announcement, which only appears after a successful save.
10. **Used the editor** for the regex instead of a shell script, then re-ran lint and type check.

## 13. Key technical decisions and why they were chosen

- **A database function for search** rather than PostgREST filter strings: user text stays a parameter (no filter injection), several words can be combined properly, and RLS still applies (`security invoker`).
- **Substring search with trigrams** instead of full-text search: people type partial names ("sweet lay"), and full-text search matches whole stemmed words. Trigram indexes keep `ILIKE '%…%'` fast.
- **Every word must match (AND):** "toronto cake" should narrow results, not widen them.
- **The URL as the only state:** shareable, bookmarkable, works with Back, and needs no client state management.
- **A Search button instead of filtering as you type or change:** changing a select shouldn't move the page under a keyboard or screen-reader user (WCAG 3.2.2), and it avoids a query per keystroke.
- **Category chips as links and city as a select:** chips are quick and visual for 10 fixed options; cities are open-ended, so a list built from real data avoids typos.
- **Lenient URL parsing:** bad parameters fall back to defaults; a directory should never error because of a link.
- **Unpublished means 404,** like other users' events: never reveal that something hidden exists.
- **`example.com` and 555 numbers in sample data:** realistic for demos, but nothing real can ever be contacted, even when outreach email arrives in Slice 16.
- **Seed only in test databases by default:** fake businesses never reach production by accident. Loading them live was an explicit, one-off choice.
- **Five phone tabs:** Account moved to the user menu on phones when an event exists, instead of squeezing six tabs onto a small screen.
- **Core without `URL` / `URLSearchParams`:** keeps `packages/core` usable unchanged by the Expo app.

## 14. What I learned from this slice

- **Shared, read-only data needs a different RLS shape:** `select` for everyone signed in, and no write grants at all, rather than ownership checks.
- **Parameters beat string-building** for search: an RPC function avoids a whole class of injection bugs.
- **`LIKE` wildcards are an injection-like problem too:** escape `%`, `_` and `\` or a search for "100%" matches everything.
- **URL-as-state makes server-rendered filtering simple,** and one link-building function keeps every link consistent.
- **Any value used to build a link** (like "Back to results") must be re-parsed and rebuilt, never echoed, to avoid open redirects.
- **Browser tests must wait for navigation** before reading `page.url()`; client-side navigation is asynchronous.
- **Optimistic UI changes what "done" means in a test:** wait for a signal that the server finished, not for the screen to change.
- **Seed data doesn't reach production**, which is a good default to understand before someone asks "where are my vendors?"
- **Green checks before merging** would have caught the test bug before it reached `main`. Branch protection would make that automatic.

## 15. Resume talking points

- Built a searchable vendor directory (Next.js 15 Server Components, Supabase) with category, city and multi-word text filters, URL-based state, pagination, and accessible, responsive cards and profiles.
- Designed a secure search API as a PostgreSQL `security invoker` function: parameterised input, escaped `LIKE` wildcards, trigram indexes, window-function totals, and RLS limiting results to published vendors.
- Locked down shared reference data with Row Level Security and column grants (read-only for users), backed by 9 integration tests covering permissions, search behaviour and data validation.
- Prevented open redirects and unsafe links by rebuilding "back" URLs from parsed state and allowing only http(s) websites, enforced both in the database and in the UI.
- Diagnosed and fixed two asynchronous browser-test races (navigation timing and optimistic UI), making CI reliable.

## 16. Interview talking points

**"How did you implement search?"**
A Postgres function, `search_vendors`, called through Supabase RPC. It splits the text into words, escapes `LIKE` wildcards, and requires every word to appear in the name or description with `ILIKE`, backed by a trigram GIN index on exactly that expression. Category and city are optional filters. It returns one page plus `count(*) over ()` for the total. It's `security invoker`, so RLS still decides what the caller can see.

**"Why not just use Supabase's filter methods?"**
Matching several words across two columns means building an `or=(…)` filter string, and user text inside that string could break or change the filter. A function takes the text as a parameter, so injection isn't possible, and it's easier to test directly in SQL.

**"How do you keep vendor data safe if every user can read it?"**
Users only get `select`, and RLS limits it to published rows. There are no insert, update or delete grants, so even a hand-crafted API call can't change a vendor. Signed-out visitors get nothing. Writes happen with the service role: seed data now, an admin-only dashboard in Slice 7. Unpublished profiles are a 404, so their existence isn't revealed.

**"Tell me about a bug."**
CI failed after merging: a browser test couldn't find "Back to vendors". The app was fine on the live site. The test clicked a vendor card and immediately read `page.url()`, but Next.js navigates client-side, so the URL was still the directory's. The test then edited the wrong URL. Waiting for the profile URL before reading it fixed it. I also fixed a similar older flake: the guest test reloaded right after an optimistic RSVP change, sometimes before the save finished, so now it waits for the success announcement.

**"How did you handle 'back to results'?"**
Cards pass the current query string to the profile as `from`. Echoing that into a link would be an open redirect, so the profile re-parses it with the same `parseVendorSearch` used by the directory and rebuilds the link with `vendorSearchHref`. The output can only ever be `/app/vendors?…`. A test proves `from=https://evil.example.com` becomes `/app/vendors`.

**"What about accessibility?"**
- A real `<form role="search">` with labels; filters apply on Search, not on change.
- Category chips are links with `aria-current="page"`.
- The result count is a status region, so screen readers hear "3 vendors" when results change.
- One stretched link per card, with a visible focus ring on the whole card.
- "(opens in a new tab)" for screen readers on external links.
- axe WCAG 2.1 AA checks on the directory and profile.

**"What would you improve?"**
- Understand category words in search ("bakery" or "cake" should find Bakers).
- Accent-insensitive search (`unaccent`) for names like "Montréal".
- Distance-based search ("within 50 km") once vendors have coordinates.
- Real vendor sourcing with consent and a removal process (NFR-4, Slice 26).
- Branch protection on `main` so a red check can't be merged.
