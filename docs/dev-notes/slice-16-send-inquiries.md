# Slice 16: Send inquiries to every selected vendor (development notes)

**PRD requirements:**
- **OUT-6:** after approval, one email goes to each vendor, and statuses become Contacted.
- **INT-8:** email goes through a sending service, from the product's own domain, with a unique reply address per vendor.
- **NFR-5:** per-user limits protect the domain's reputation.
- **TEC-4:** sending is done on the server, never from the browser.

**Founder decisions (Dec 14–16, 2026):**
- **A domain of our own: `kimsplanner.com`,** bought in Vercel, so its DNS records live there. Vendors see `"Jordan Reyes via Kim's Planner" <outreach@kimsplanner.com>`, and replies go to `reply+<token>@reply.kimsplanner.com`.
- **Resend, not Postmark.** The slice was built for Postmark first. Postmark refused a Gmail address at sign-up and needs an address on your own domain, and the founder wanted the cheapest option. Resend's free plan (3,000 emails a month, at most 100 a day, receiving included) accepts any sign-up email. Switching took one file, the test stand-in and the setup guide, before anything was committed.
- **Limits: 25 vendor emails per user per day, and 5 inquiries per hour** (proposed in the slice, kept by the founder).

**Shipped in three PRs:**
- **PR #48** (`5220c53`, merged as `16890aa`): the slice. It was merged before CI finished, and CI then failed on the new browser test (bug 1 below).
- **PR #49** (`8b7a900`, merged as `c72da79`): fix for inquiries staying "Sending", with a migration. Also merged before CI finished; CI then failed further along, on a contrast check (bug 2).
- **PR #50** (`7dc0081`, merged as `42c5d80`): the contrast fix. CI passed on the PR and then on `main`: **68 of 68** browser tests each time. Vercel deployed it.

**Live:** https://kims-planner-kimberlyb.vercel.app. Both migrations were applied to the live database before their code was merged, each after a dry run showed it was the only one missing:
- `20261214120000_send_inquiries.sql`. Checked:
  - `messages` and `send_usage` have Row Level Security, with one read-own policy each. Signed-in users can read their own rows but can't add or change any; signed-out visitors can't read them.
  - `start_inquiry_send` and `start_vendor_retry` are callable by signed-in users only.
  - `record_vendor_send` is callable only by the server (service role); `take_send_quota` and the trigger function can't be called by anyone directly.
  - The limits are 25 a day and 5 an hour. The inquiry-vendor link is `on delete set null`, and the trigger is on.
  - Users still can't change `send_status`. The migration is recorded as applied.
- `20261216120000_settle_inquiry_sends.sql`. Checked: `record_vendor_send` locks the inquiry, is still service-role only, and no inquiry is stuck on Sending.

**The founder's test on the preview:** with Resend set up and `kimsplanner.com` verified, the founder sent a real inquiry to a test vendor with their own email address. It arrived from "<name> via Kim's Planner", and Reply pointed at a `reply+…@reply.kimsplanner.com` address. A public DNS lookup confirmed the DKIM, SPF and reply (MX) records.

---

## 1. Problem it solves

Slice 15 ended with an approved email and nowhere to send it. Slice 16 sends it:

- **Send to N vendors:** a confirmation lists the vendors, then **Send now** emails each one separately. No vendor sees who else was contacted.
- **Status for each vendor:** Sent, or Failed with the reason and a **Retry** button.
- **Contacted, automatically:** every vendor who was sent to becomes **Contacted** in My vendors.
- **Messages tab:** the first version of the hub, with each contacted vendor and the email they were sent.
- **Coming soon, until it's set up:** if the email settings aren't in Vercel, approved inquiries say so and nothing is sent.

## 2. User problem or business need

- **User:** "I picked five bakers and wrote one great email. I don't want to copy it into five emails, attach the same photos five times, and keep track of who I've written to."
- **Business:** this is the moment Premium saves real time. It also carries risk, because the emails go out from the product's own domain. The limits, one email per vendor, and an honest "via Kim's Planner" sender protect that domain's reputation, so emails keep landing in inboxes for every user.

## 3. Database tables involved and why they exist

### New tables
| Table | Why |
|---|---|
| `messages` | One row per email in a vendor conversation. Slice 16 adds outbound ones; Slice 17 will add replies. Columns: direction, from, to, subject, text, the sending service's message id (unique), and when it was sent or received. |
| `send_usage` | Counts sends per user and period: `vendor_emails_day` (UTC day) and `inquiries_hour`. Users can read their own counts, nothing more. |

### Changes to `inquiry_vendors`
| Column | Why |
|---|---|
| `send_status` | Now pending, sending, sent or failed. |
| `claimed_at` | When a send started, so a send stuck for more than 10 minutes can be retried. |
| `vendor_name`, `vendor_email` | A copy taken when sending, so the conversation keeps the vendor's name even if the vendor is removed from My vendors or the directory changes. |
| `saved_vendor_id` | Now optional, `on delete set null`, for the same reason. |

A trigger on `saved_vendors` still removes the vendor from **unsent** inquiries when it's removed from My vendors. That matches the old behaviour for vendors who haven't been contacted.

### Functions
| Function | Purpose |
|---|---|
| `send_limit(kind)` | 25 for vendor emails a day, 5 for inquiries an hour. Mirrored by `SEND_LIMITS` in core; an integration test checks they match. |
| `take_send_quota(user, emails, inquiries)` | Internal. Adds to both counts in one statement, only if they stay within the limits, or raises `send_limit_day` / `send_limit_hour`. |
| `start_inquiry_send(inquiry)` | Checks the owner, Premium and that the inquiry is approved. Marks vendors with no email (or no longer listed) as failed, takes the quota, sets the inquiry to sending, and **claims** each pending vendor (pending → sending). Returns the claimed vendors with their reply tokens. |
| `start_vendor_retry(inquiry_vendor)` | The same checks for one failed vendor (or one stuck sending for 10 minutes); takes one vendor email from the quota and claims it. |
| `record_vendor_send(…)` | Server only. Saves one vendor's result: on success, the outbound message, and Contacted (if still Saved); on failure, the reason, and gives the day's email back. When no vendor is left pending or sending, the inquiry becomes Sent (if any were sent) or goes back to Approved. |

## 4. API endpoints involved and their purpose

No API Routes yet. Server Actions in `inquiries/actions.ts`:

| Action | Purpose |
|---|---|
| `sendInquiry(eventId, inquiryId)` | Checks the email settings, calls `start_inquiry_send`, sends to the claimed vendors, then returns a summary: "Sent to 2 vendors." or "Sent to 1 of 2 vendors. Retry the others from the list below." |
| `retryVendorSend(eventId, inquiryId, inquiryVendorId)` | The same, for one vendor through `start_vendor_retry`. |

Both refresh the inquiry, My vendors and Messages pages. The builder page has `maxDuration = 60`, so Vercel allows time for several emails with photos.

### Resend
`lib/email/resend.ts` (server only) calls `POST https://api.resend.com/emails` with `fetch`, no SDK:
- `from`, `to`, `reply_to`, `subject`, `text`, a `category: inquiry` tag, and the photos as base64 `attachments`.
- A 20-second timeout. It never throws: it returns the message id, or a short reason such as `Resend 403 (validation_error: …)`.
- Settings: `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS`, `EMAIL_REPLY_DOMAIN` and `SUPABASE_SERVICE_ROLE_KEY` (all needed, or sending shows "coming soon"), plus `RESEND_API_URL` (tests point it at a stand-in).

## 5. Files created or modified and why they are important

### Database
- `20261214120000_send_inquiries.sql`: the tables, the column changes, the trigger, and the send functions.
- `20261216120000_settle_inquiry_sends.sql`: `record_vendor_send` locks the inquiry first, and stuck inquiries are repaired (bug 1).

### Shared logic (`packages/core/src/inquiry-send.ts`)
- `buildOutboundEmail(...)`: from, reply-to, subject, and the body with a short footer ("Sent with Kim's Planner on behalf of Jordan Reyes. Reply to this email to answer them directly."), plus photo links when they're too big to attach.
- `headerSafeName`: removes characters that could break or add email headers.
- `replyAddress`, `SEND_LIMITS`, `ATTACHMENTS_TOTAL_MAX_BYTES` (10 MB), `sendStatusLabel`, `sendMessage(code)`.

### Web app
- `lib/email/resend.ts`: settings and the Resend call (above).
- `lib/inquiry-send.ts`: loads the photos (attachments, or 30-day signed links above 10 MB), sends to up to 4 vendors at a time, and records each result.
- `lib/inquiries.ts`: each vendor's send status, sent date and error, with the saved name as a fallback.
- `lib/messages.ts` and `hub/page.tsx`: the Messages page.
- `components/inquiries/send-panel.tsx`: the send button, confirmation, result, per-vendor list and Retry.
- The builder page: "Your email" once sent, with "Replies from vendors will come to you."
- `components/vendors/vendor-tabs.tsx`: a fourth tab, **Messages**. On phones the tabs are two rows of two.
- `.env.example` and `docs/email-setup.md`: the settings and a step-by-step setup guide for Resend and the DNS records.

### Tests
- `packages/core/src/inquiry-send.test.ts` (5).
- `tests/integration/inquiry-send.int.test.ts` (4).
- `e2e/inquiries.spec.ts` (1 new test) and `e2e/mock-resend.mjs`, a stand-in Resend server.
- `playwright.config.ts`: starts the stand-in and passes the email settings to the app.

## 6. Authentication flow step by step

1. The action calls `requireUser()` and validates the ids.
2. `start_inquiry_send` runs as the user. It reads `auth.uid()`, so it only claims vendors on the user's own inquiries, and it checks Premium and that the event is editable.
3. The quota is taken for that user inside the same function. Users can't call `take_send_quota` directly or write `send_usage`.
4. The server sends each email with the Resend key from its environment. The browser never sees the key, the vendor's address list, or the reply tokens.
5. Each result is recorded with the service-role client, because users must not be able to mark their own sends as sent or failed.
6. The pages read messages and statuses as the user, so Row Level Security shows only their own.

## 7. How the feature works from the user's perspective

1. **Jordan approves** the email to two bakers. The page shows **Send to 2 vendors**, with both bakers listed as "Not sent yet".
2. **They click it.** A dialog asks "Send to 2 vendors?", lists the bakers, and explains each gets their own email with the photos.
3. **They click Send now.** A few seconds later: "Sent to 1 of 2 vendors. Retry the others from the list below." Sweet Layers shows **Sent**; Sugar & Lace shows **Failed** with the reason.
4. **They click Retry.** "Sent to 1 vendor." Both show Sent, and the page says replies will come to them.
5. **In My vendors,** both bakers are now **Contacted**.
6. **In Messages,** each baker has a conversation with the email Jordan sent.
7. **The vendor** gets an email from "Jordan Reyes via Kim's Planner" with the photos attached. Replying goes to that vendor's own reply address.

## 8. How the feature works technically

- **Claim, then send, then record.** The database first moves each vendor from pending to sending in one locked transaction, and only claimed vendors are emailed. A second click finds nothing pending and sends nothing.
- **Recording in parallel, settled in order.** Results for one inquiry are recorded one at a time (the inquiry row is locked), so the last result always moves the inquiry to Sent (bug 1).
- **Limits taken up front, refunded on failure.** The whole batch is counted before sending, so fast clicks can't go past the limit. A failed email gives its count back.
- **Photos:** read from private storage on the server and attached as `colour-palette-1.jpg`, `inspiration-photo-2.jpg` and so on. Above 10 MB in total, the email has links valid for 30 days instead.
- **Up to 4 vendors at a time,** so a large inquiry finishes well within Vercel's time limit.
- **A stuck send can be retried.** If the server stops mid-send, a vendor left sending for more than 10 minutes shows Retry.
- **Tests never send email:** Playwright starts `mock-resend.mjs`, which keeps what it "sent" for the test to inspect and can fail the next send to one address.

## 9. Security considerations implemented

- **The key stays on the server:** `server-only` module, not `NEXT_PUBLIC_`.
- **A sending-only key,** limited to `kimsplanner.com`.
- **No double sends:** the claim happens in the database, under a lock.
- **Limits in the database,** counted atomically; users can read but not change them.
- **Users can't fake results:** only the server records sends, and `send_status` can't be written directly.
- **Header injection:** names and subjects are cleaned before they go into email headers, and a unit test tries to add a `Bcc:` line.
- **Each vendor gets a separate email,** so no addresses are shared.
- **Unguessable reply tokens** (from Slice 14) tie each reply to one conversation.
- **Honest sender:** "via Kim's Planner" and the footer say who sent it, and replies reach the user.
- **Accessibility:** the Failed badge and the message date line were darkened to meet contrast rules.

## 10. Tests added

**Unit tests: 5 new (core now 224)**
- From and Reply-To are built correctly, and the footer names the user.
- Photo links appear when the photos are too big to attach.
- A name or subject with a new line can't add headers.
- Works without a user name.
- Reply addresses, safe names, status labels and messages.

**PGlite checks: 45 for sending (Slice 14 and 15 checks still pass)**
- Claiming, double clicks, other users, free and lapsed users, unapproved inquiries.
- Vendors with no email or unlisted are marked failed; nothing left to send is refused.
- Day and hour limits; refunds on failure; users can't change counts or record results.
- Retry: only failed or stuck vendors, and it takes one email.
- Recording: the message, Contacted (not over Replied or Confirmed), Sent or back to Approved, and `sent_at`.
- Removing a vendor: unsent inquiries drop it, contacted ones keep the conversation.

**Database integration tests (`inquiry-send.int.test.ts`, local Supabase): 4**
1. Two clicks at once send once, and two results recorded at the same moment still settle the inquiry.
2. A failure is refunded and can be retried.
3. The daily limit is enforced and matches the app's.
4. Removing a contacted vendor from My vendors keeps the conversation.

**Browser test (desktop and phone)**
- Send to two bakers with one set to fail: one Sent, one Failed, inquiry Sent.
- Retry sends only the failed one.
- The stand-in received exactly two emails, one per vendor, each with its own reply address matching the database, the right From, footer and photo.
- Both vendors are Contacted; Messages shows the conversation.
- Accessibility checks on the dialog, the sent page and Messages.

**Local checks:** a throwaway preview of the send panel and tabs (never committed) on desktop and phone: no accessibility problems after the fixes, no sideways scrolling, no console errors.

## 11. Bugs encountered

1. **An inquiry sent to several vendors stayed "Sending."** Every email went out and every vendor showed the right status, but the inquiry never moved to Sent. The founder's test used one vendor, so only CI saw it.
2. **The date line in sent messages failed the contrast check** (3.89:1, below 4.5:1). The local preview didn't cover the Messages page with a message in it.
3. **The Failed badge failed the contrast check** (3.41:1), found in the local preview.
4. **`sent_at` stayed empty** if the last result recorded was a failure, found by a PGlite check.
5. **The vendor tabs wrapped onto three lines on phones** once a fourth tab was added.
6. **Postmark refused a Gmail sign-up,** which led to the switch to Resend.
7. **Two PRs were merged before CI finished,** so both failures reached `main` before they were caught.

## 12. How the bugs were fixed

1. **Lock the inquiry first.** Results were recorded in parallel, and each check for "anyone still sending?" ran before the other result had saved, so neither moved the inquiry on. `record_vendor_send` now locks the inquiry row first, so results are recorded one after another. The fix migration also repaired any stuck inquiries (there were none live). The integration test now records results at the same moment, as the app does.
2. The date line uses `text-plum` (5.68:1).
3. The Failed badge uses `bg-rosewater/35`.
4. `sent_at` is set whenever any vendor was sent, whichever result comes last.
5. Two rows of two on phones, one row from tablet width up.
6. Switched to Resend before committing (see the founder decisions).
7. Each merge was followed by a CI check, and the last PR waited for green. Branch protection on `main` would enforce this.

## 13. Key technical decisions and why they were chosen

- **Our own domain, "via Kim's Planner":** a shared domain can't be verified, and sending "as" the user from their Gmail would fail SPF and DKIM. The sender name keeps it personal; Reply-To gets replies back.
- **A reply address per vendor:** a token in `reply+token@` tells Slice 17 which conversation a reply belongs to, without guessing from subjects.
- **Resend:** free at this stage, sending and receiving in one service, and any sign-up email.
- **`fetch`, not the Resend SDK:** one endpoint, no new dependency, and easy to point at a stand-in.
- **The claim pattern in the database:** the only reliable guard against double sends across many server instances.
- **Count the batch first, refund failures:** fair, and no way past the limits with fast clicks.
- **Name and email copied at send time:** the conversation stays readable whatever later happens to the vendor.
- **Off until configured:** the code could ship before the domain and keys existed, and nothing breaks without them.
- **Send from a Server Action, not a background job:** simple, and 4 at a time finishes in seconds. A queue can come later if inquiries grow.

## 14. What I learned from this slice

- **Concurrency bugs hide in single-item tests.** One vendor worked; two at the same moment didn't. Tests should run things in parallel the way the app does.
- **"Check then act" needs a lock** when two transactions can check at once.
- **Email deliverability is mostly DNS:** DKIM, SPF, DMARC and an MX record for replies, whichever provider sends.
- **Provider sign-up rules matter for solo developers:** some email services require an address on your own domain.
- **Accessibility checks only cover what they visit:** the Messages page needed a message in it to be checked.
- **Merging before CI finishes lets failures reach `main`.**

## 15. Resume talking points

- Built per-vendor email sending through Resend from a verified custom domain, with unique reply addresses, photo attachments, and retry for failures, using Next.js Server Actions and PostgreSQL functions.
- Prevented duplicate sends with a database claim (pending → sending under a row lock), enforced per-user daily and hourly limits with atomic upserts and refunds, and fixed a concurrency bug by serialising result recording with a row lock.
- Covered it with 45 PGlite checks, concurrency integration tests and end-to-end tests against a mock email API that can fail on demand.

## 16. Interview talking points

**"How do you make sure an email is never sent twice?"**
Sending starts with a database function that locks the inquiry and moves each vendor from pending to sending. Only vendors claimed by that call are emailed. A second click, or a second server, finds nothing pending.

**"Tell me about a bug."**
An inquiry sent to several vendors stayed on "Sending". The emails went out, so it looked fine with one vendor. The results were recorded in parallel, and each recording asked "is anyone still sending?" before the other had saved, so both saw the other and neither finished. Locking the inquiry row at the start of recording made them run in turn. The integration test now records results at the same moment.

**"How do you protect your sending domain?"**
Per-user limits in the database, one email per vendor, an honest sender name and footer, DKIM, SPF and DMARC on the domain, and replies that work, so vendors don't mark the emails as spam.

**"Why not send from the user's own email address?"**
We can't prove we're allowed to send as their Gmail, so it would fail SPF and DKIM and land in spam. Sending from our domain "via Kim's Planner" with Reply-To pointing back gets delivered and keeps replies in the app.

**"What would you improve?"**
- Branch protection on `main`, so PRs can't merge before CI passes.
- Delivery tracking: bounces and spam complaints from Resend's webhooks.
- A background queue if inquiries grow beyond a handful of vendors.
- Show users how many sends they have left today.
