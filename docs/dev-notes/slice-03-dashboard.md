# Slice 3: Event dashboard with countdown (development notes)

**PRD requirements:** DSH-1 (the dashboard shows an event countdown). It also lays out the cards that DSH-2 (guests and RSVPs), DSH-3 (budget) and DSH-4 (upcoming tasks and appointments) will fill in Slices 4, 5 and 11.
**Shipped:** PR #7 (`aa54ec1`, merged as `800d69d`). It was built on top of the Slice 2 contrast fix (PR #6, `bc50874`), which merged just before it.
**Live:** https://kims-planner-kimberlyb.vercel.app

---

## 1. Problem it solves

After Slice 2 the event page only listed the event's details. People planning an event constantly ask one question, *"how long do we have?"*, and the PRD asks for the dashboard to answer it first. Slice 3 turns the event page into a **dashboard**:

- A large, always-correct **countdown**: "142 days to go", "1 day to go", "Today!", "3 days ago".
- A **grid of summary cards** (Guests & RSVPs, Budget, Coming up) that later slices fill in, so the page's structure is settled now and each later slice only adds data.

## 2. User problem or business need

- **User:** "I open the app and immediately see how many days are left, then what needs attention." Less stress is one of the PRD's experience goals.
- **Business:** the dashboard is the home screen people return to every day. A clear countdown with a summary grid makes the product feel organised and gives every later feature a natural place to surface.
- **Correctness matters more than it seems:** a countdown that's off by one day near midnight, or for someone in another time zone, looks broken and erodes trust. The PRD's acceptance criterion explicitly asks for correctness "across time zones", including leap years.

## 3. Database tables involved and why they exist

**No database changes in this slice.** The dashboard reads the existing `public.events` table from Slice 2:

| Column used | Why |
| --- | --- |
| `event_date` (`date`) | The countdown target. Storing it as a calendar `date`, not a timestamp (a Slice 2 decision), is what makes the countdown maths simple and safe. |
| `name`, `type`, `custom_type`, `city`, `venue` | The header card. |

Row Level Security from Slice 2 still decides who can read the row (owner only).

## 4. API endpoints involved and their purpose

**No new endpoints.** The page is a Server Component that reads data directly:

| Piece | Purpose |
| --- | --- |
| `getEventOr404(eventId)` (`lib/events.ts`, Slice 2) | Loads the event as the signed-in user (RLS applies). Returns a 404 for bad IDs and for other users' events. |
| `updateEvent` Server Action (Slice 2) | Used through "Edit event details" when the date changes. The dashboard shows the new countdown afterwards. |

The countdown itself makes **no network request**. The browser computes it locally from the event date.

## 5. Files created or modified and why they are important

### Shared logic (`packages/core/src`)
- **`countdown.ts` (new):**
  - `daysBetween(from, to)`: whole calendar days between two `YYYY-MM-DD` dates, computed via UTC midnight so daylight saving can't shift it.
  - `countdown(eventDate, today)`: returns `{ state: "upcoming" | "today" | "past", days, label }` with the exact text ("1 day to go", "1,095 days to go", "Today!", "3 days ago").
  - `utcDateString(instant)`: the UTC calendar date, used by the server.
  - `localDateString(instant, timeZone?)`: the calendar date in a given time zone, or the runtime's own (the viewer's, in the browser).
- **`countdown.test.ts` (new):** 12 unit tests.
- **`index.ts`:** exports the new module.

### Web app (`apps/web`)
- **`components/dashboard/countdown-card.tsx` (new, client component):** shows the countdown, starting from the server's date and recalculating in the viewer's time zone (see section 8).
- **`components/dashboard/summary-card.tsx` (new):** a reusable tile with a title, big value, detail, optional link and empty state, plus an optional "Coming soon" badge. Each card is a `<section>` labelled by its heading, so screen readers can jump between them as regions.
- **`app/(app)/app/events/[eventId]/page.tsx` (modified):** the dashboard layout. A header card (type, name, date, place, countdown, Edit button) and a responsive grid of three summary cards.
- **`e2e/dashboard.spec.ts` (new):** browser tests for the countdown, layout, accessibility and time zones.

### Carried in from the Slice 2 follow-up (PR #6, merged just before)
- **`core/src/contrast.ts` and `contrast.test.ts`:** `blendOver()` and the rule "muted text only on ivory or white cards".
- **`settings/page.tsx` and `globals.css`:** the plum subtitle and the written contrast rule.

The dashboard was built following that rule: all muted text sits inside the ivory header card or the white summary cards.

## 6. Authentication flow step by step

Slice 3 adds no new auth logic. Opening the dashboard works like this:

1. **Middleware** (Slice 1) verifies and refreshes the session cookie with `getClaims()`. Signed out means a redirect to `/login?next=/app/events/<id>`.
2. **The layout** calls `requireUser()` (authoritative `getUser()`) and `getMyEvents()` for the navigation.
3. **The page** calls `getEventOr404(id)`: it checks the UUID format, then queries `events` as the user, so RLS (`auth.uid() = owner_id`) applies. Not yours, or not there, means a 404.
4. The server renders the page, including the countdown at the UTC date, with `Cache-Control: no-store` (private page).
5. The browser hydrates `CountdownCard`, which recalculates with the viewer's local date. That step is pure arithmetic: no data or credentials involved.

## 7. How the feature works from the user's perspective

- **The header card** shows the event type (for example "WEDDING"), the event name, the full date ("Saturday, June 12, 2027"), the venue and city, then a big countdown:
  - **192**, with **DAYS TO GO** underneath.
  - **1 day to go** the day before.
  - **Today!** in script, with "It's your big day. Enjoy every moment."
  - **3 days ago**, with "We hope it was wonderful." after the event.
- **Edit event details** is right there. Change the date and the countdown follows.
- **Three cards:** **Guests & RSVPs**, **Budget** and **Coming up**. Each says what it will show and carries a "Coming soon" badge until its slice ships.
- **Layout:** one column on phones, two on tablets, three on laptops.
- **If the page stays open past midnight,** the countdown updates within a minute.

## 8. How the feature works technically

**The time-zone problem.** "How many days until June 15?" depends on *what today is*, and today depends on where you are. At 03:30 UTC on June 15, it's still **June 14 in Vancouver** but already **June 15 in Tokyo**. The server (Vercel) runs in UTC and doesn't know the viewer's time zone.

**The approach:**
1. **Only calendar dates in the maths.** `daysBetween` turns both dates into `Date.UTC(y, m-1, d)` and divides by 86,400,000. Both sides are UTC midnight, so there are no 23- or 25-hour days from daylight saving, and leap days are counted correctly.
2. **The server renders with its own date.** The page passes `serverToday = utcDateString(new Date())` to `CountdownCard`.
3. **The client starts from the same value,** `useState(serverToday)`. The first client render produces exactly the same HTML as the server, so there's **no hydration mismatch** (React would warn and discard the server HTML if they differed).
4. **Then it corrects itself.** A `useEffect` sets `today` to `localDateString(new Date())` (the browser's time zone) and re-renders. For most people that's the same day, so nothing visibly changes. Near midnight UTC, it fixes the number before they notice.
5. **It stays correct over time.** A `setInterval` re-checks every minute, so a tab left open overnight rolls over, and the interval is cleared when the component unmounts.

**Formatting:** `countdown()` returns structured data (`state`, `days`, `label`), not just a string. The UI uses `state` to choose the layout ("Today!" in script vs a big number) and the label for text. Numbers use `Intl.NumberFormat` ("1,095"), and "1 day" vs "2 days" is handled in one place.

**Accessibility:** the big number and "days to go" are two styled `<span>`s inside one `<p>`, so a screen reader reads one sentence ("142 days to go"). The summary cards are `<section aria-labelledby>` regions.

**Layout:** a CSS grid, `grid gap-4 md:grid-cols-2 lg:grid-cols-3`. "Coming up" spans both columns at tablet width so there's no orphan card.

## 9. Security considerations implemented

| Risk | What we did |
| --- | --- |
| Seeing another user's event dashboard | Unchanged from Slice 2: `getEventOr404` reads as the user (RLS), with a 404 for others' events and for bad IDs. |
| Leaking data through the countdown | The countdown is computed in the browser from a date already on the page. No new endpoint, no new data exposed. |
| Caching private pages | `/app/*` still sends `Cache-Control: private, no-store` (Slice 1 middleware). |
| Tests touching production | The new browser tests create accounts, so they run only against the local Supabase in CI (`E2E_SUPABASE=local`). |
| Accessibility as a quality gate | Every dashboard state is checked with axe (WCAG 2.1 AA) in CI, and the contrast rule from the Slice 2 follow-up was applied from the start. |

There are no new inputs or endpoints in this slice, so no new attack surface.

## 10. Tests added

**Unit tests (`packages/core/src/countdown.test.ts`): 12**
- `daysBetween`:
  - Whole days forward, zero and backward.
  - **Leap years:** Feb 28 → Mar 1 is 2 days in 2028 and 1 day in 2027, and a year spanning Feb 29 is 366 days.
  - **Daylight saving:** the 2028 spring-forward and fall-back weekends still count 2 days.
  - Rejects invalid dates (`2028-02-30`, `"June 15"`).
- `countdown`:
  - "142 days to go".
  - The singular "1 day to go" and "1 day ago".
  - "Today!".
  - "3 days ago".
  - "1,095 days to go" (thousands separator).
- **Time zones (same instant, 2028-06-15 03:30 UTC):**
  - `utcDateString` gives June 15.
  - `localDateString` gives June 14 in Vancouver and June 15 in Tokyo and Kiritimati.
  - The countdown reads "1 day to go" in Vancouver and "Today!" in Tokyo.

**Browser tests (`e2e/dashboard.spec.ts`): 3, each on desktop and phone (6 runs), local Supabase in CI only**
1. **Countdown and layout:**
   - Create an event 42 days out and see "42 days to go".
   - All three card headings are present.
   - **On phones the cards stack; on desktop they sit side by side,** checked by comparing the cards' on-screen positions.
   - axe finds no violations.
   - Changing the date to tomorrow shows "1 day to go", today shows "Today!", and 3 days ago shows "3 days ago".
2. **Viewer in `Pacific/Kiritimati` (UTC+14):** an event dated the browser's today shows "Today!".
3. **Viewer in `Pacific/Pago_Pago` (UTC−11):** the same.

These two zones are 25 hours apart, so **at any moment at least one of them is on a different calendar day than the UTC server**. Together, the two tests can only pass if the countdown really uses the viewer's date.

**Local check before pushing:** the same components on a throwaway page, with the same checks plus emulated time zones. All 6 runs passed. The page was then deleted.

## 11. Bugs encountered

1. **"Coming soon" badges squeezed the card titles on laptops.** "Guests & RSVPs" and "Coming up" wrapped onto two lines because the title and badge shared one row. Found during the visual check, not by tests.
2. **OneDrive locked `.next` again** (`EINVAL: invalid argument, readlink …\.next\static\media\…woff2`), twice, stopping the dev server.
3. **The Playwright run printed nothing at all.** My preview dev server was still using port 3000. In CI mode, Playwright's web server refuses to reuse an existing server, so it couldn't start its own.
4. **Process (again):** PR #7 was merged while its checks were still running, the third time this has happened.

The design challenge (not a bug, but the main risk): the server can't know the viewer's time zone, and computing "today" on the client naively causes hydration mismatches. Section 8 covers how that was solved.

## 12. How the bugs were fixed

1. **Badge:** the card header is now `flex flex-wrap` with `whitespace-nowrap` on the title, so the badge drops below the title instead of squeezing it. Re-checked visually, and the layout and accessibility checks still passed.
2. **OneDrive:** deleted `apps/web/.next` and restarted. The lasting fix is still moving the project out of OneDrive (for example `C:\dev\kims-planner`).
3. **Port 3000:** stopped the preview server, then the full Playwright run passed (10 passed, with the account-based tests skipped locally as designed).
4. **Process:** CI results are checked after the merge (see the "CI result" note below). The real fix is GitHub branch protection on `main` ("Require status checks to pass before merging").

> **CI result for PR #7 and `main` (`800d69d`):** both runs passed. All **22** Playwright tests passed with **none skipped**, so the new countdown, layout and time-zone tests (Kiritimati and Pago Pago) ran against a real local Supabase on desktop and phone. Vercel deployed the merge successfully. This is the first slice whose checks were green on the first try.

## 13. Key technical decisions and why they were chosen

- **Calendar-date arithmetic instead of timestamps:** subtracting midnights in UTC is immune to daylight saving and time zones. It builds on Slice 2's choice to store `event_date` as `date`.
- **Compute "today" in the browser, render the first pass with the server's date:** this gives a correct number for the viewer without a hydration mismatch, and without storing the user's time zone. The alternative of storing a time zone in the profile (or a cookie) adds a setting users must keep right and still breaks when they travel.
- **`countdown()` returns structured data:** the UI picks the layout from `state` and the text from `label`, and the logic is testable without rendering anything.
- **Pure functions in `packages/core`:** the future Expo app shows the same countdown with the same code and tests.
- **A one-minute interval instead of scheduling a timer for exactly midnight:** simpler and robust to sleep and wake and clock changes, at negligible cost.
- **Testing time zones with emulation, not by changing the CI machine's clock:** Playwright's `timezoneId` runs the browser in any zone. Choosing two zones 25 hours apart makes the test meaningful at every hour of the day.
- **Summary cards as placeholders now:** the page layout, accessibility and responsive behaviour are designed and tested once. Slices 4, 5 and 11 only supply values.
- **`<section aria-labelledby>` for cards:** screen-reader users can jump between named regions, and tests can find cards by name (`getByRole("region", { name })`).

## 14. What I learned from this slice

- **"Today" is not a universal fact.** Any date shown to a user has to be computed in *their* time zone, and the server usually doesn't know it.
- **Hydration rules:** the client's first render must match the server's HTML exactly. Change values in `useEffect` after hydration, not during the first render.
- **Leap years and daylight saving are classic sources of off-by-one bugs.** Testing the boundary dates explicitly (Feb 28 to Mar 1, the DST weekends) is cheap insurance.
- **Return structured results from logic functions,** not pre-formatted strings, so the UI can make decisions and the tests stay readable.
- **Design tests so they're meaningful at any time of day.** Two time zones 25 hours apart guarantee the time-zone test actually exercises the code path.
- **Visual checks still matter:** the squeezed titles passed every automated test.
- **Tooling quirks:** check for port conflicts when a test runner silently does nothing.
- **Merge only after checks pass.** It's a habit, and branch protection enforces it.

## 15. Resume talking points

- Built an event dashboard with a time-zone-correct countdown in Next.js 15 and React 19. It renders on the server and recalculates in the viewer's local time zone without hydration mismatches.
- Wrote calendar-date utilities that are immune to daylight saving and leap-year errors, with unit tests covering DST transitions, leap days and the same instant in multiple time zones.
- Wrote end-to-end tests that emulate browsers in UTC+14 and UTC−11, guaranteeing time-zone handling is exercised whenever CI runs.
- Designed reusable, accessible dashboard components (labelled regions, single-sentence screen-reader output) and a responsive grid (1, 2 or 3 columns) verified by layout assertions in Playwright.

## 16. Interview talking points

**"How did you make the countdown correct across time zones?"**
The event date is stored as a calendar `date`, not a timestamp. "Today" depends on the viewer, so the server renders with its own UTC date, and on the client the component starts from that same value (so hydration matches), then recalculates with the browser's local date in an effect. The arithmetic subtracts UTC midnights, so daylight saving and time zones never shift a day.

**"Why not just compute it on the server?"**
The server doesn't know the viewer's time zone. I could store one per user, but that's another setting to keep correct, and it's wrong when people travel. The browser always knows its current zone.

**"What's a hydration mismatch, and how did you avoid it?"**
React hydrates server HTML by re-running the components in the browser and expects identical output. If the client used its local date in the first render, the HTML could differ near midnight and React would warn and re-render. I initialise state with the server's value and only switch to the local date in `useEffect`, after hydration.

**"How do you test time-zone logic reliably?"**
- **Unit tests:** fix the instant (`2028-06-15 03:30 UTC`) and assert the local date in Vancouver vs Tokyo.
- **Browser tests:** Playwright's `timezoneId` runs browsers in Kiritimati (UTC+14) and Pago Pago (UTC−11). They're 25 hours apart, so at any moment one of them is on a different day than the UTC server, and the tests only pass if the client logic works.

**"What edge cases did you consider?"**
- Leap years.
- Daylight-saving weekends.
- "1 day" vs "2 days".
- The event day itself.
- Past events.
- Large numbers ("1,095").
- Invalid dates.
- A tab left open past midnight (a one-minute re-check).

**"Tell me about something tests didn't catch."**
The "Coming soon" badge squeezed the card titles onto two lines on laptops. Every automated test passed, but a visual check caught it, and I fixed it with a wrapping header. Automated tests verify behaviour and accessibility; they don't judge layout quality.

**"What would you do next?"**
Fill the summary cards with real data as Guests (Slice 4), Budget (Slice 5) and the Calendar (Slice 11) land. And turn on branch protection so PRs can't merge before checks pass.
