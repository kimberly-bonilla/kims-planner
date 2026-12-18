# Slice 17: Capture vendor replies (development notes)

**PRD requirements:**
- **HUB-1:** a vendor's reply from their usual email app appears in the app.
- **HUB-2:** the vendor's status becomes Replied automatically.
- **INT-9:** replies are received through the email service's inbound webhook.
- **New-reply notification:** the user is told in the app and by email.

**Founder decisions (Dec 17, 2026):**
- **A second Resend key with Full access,** kept apart from the sending key. Resend has only two permission levels, and reading received emails needs Full access; the sending key stays limited to sending.
- **The reply addresses already worked:** the founder's test reply in Slice 16 reached Resend, so plus-addresses (`reply+token@reply.kimsplanner.com`) were confirmed before building.
- **The site moved to `www.kimsplanner.com`** during this slice. The webhook uses the `www` address, because `kimsplanner.com` redirects and webhooks don't follow redirects.

**Shipped in four PRs:**
- **PR #52** (`0944bd7`, merged as `b7069f5`): the slice. Merged before CI finished; CI then failed on a test bug (bug 3 below).
- **PR #53** (`4d3afe8`, merged as `021e857`): recording reply emails on the notification (bug 2), with a migration, and the first test fix.
- **PR #54** (`00a6524`, merged as `3bf75ba`): the second test fix (bug 4). Merged while CI was red.
- **PR #55** (`40d9620`, merged as `51a48ca`): the third test fix (bug 5). CI passed on the PR (**68 of 68** browser tests) and then on `main`. Vercel deployed it.

**Live:** https://www.kimsplanner.com. Both migrations were applied to the live database before their code was merged, each after a dry run:
- `20261217120000_vendor_replies.sql`. Checked:
  - `message_attachments` has Row Level Security: signed-in users read their own, can't add any; signed-out visitors can't read it.
  - `inbound_failures` has Row Level Security, and no user can read it.
  - The `message-attachments` bucket is private, with a read-own policy.
  - `record_vendor_reply` is callable only by the server; `messages` has its 3 new columns. Recorded as applied.
- `20261218120000_notification_channels.sql`. Checked: `mark_notification_sent` exists and only the server can call it.

**The founder's test on the live site:** a reply from the founder's inbox to a test inquiry showed up in Messages without the quoted email, the vendor became Replied, and the "… replied to your inquiry" email arrived. It worked once the receiving key was given Full access (bug 1).

---

## 1. Problem it solves

Slice 16 sent inquiries, but vendors' answers only reached Resend's dashboard. Slice 17 brings them into the app:

- **Replies land in the right conversation:** each vendor's reply appears under the email they were sent, in **Messages**, and later replies join the same conversation.
- **Only the new text:** the quoted earlier email is removed (the full text is kept too).
- **Files:** what the vendor attaches is saved privately and downloadable.
- **Replied:** the vendor's status changes on its own. A Confirmed vendor stays Confirmed.
- **Notifications:** "Sweet Layers Bakery replied to your inquiry" in the app and by email, linking to Messages.
- **Nothing lost:** an email the app can't match is kept aside with the reason; one it can't read yet is retried by Resend.

## 2. User problem or business need

- **User:** "I sent five inquiries. Now I need to know who answered and what they said, without digging through my inbox."
- **Business:** replies are what makes the outreach feature pay off, and they set up the next slices: the full hub (18), replying from the app (18b), comparing vendors (19) and confirming one (20).

## 3. Database tables involved and why they exist

### New tables
| Table | Why |
|---|---|
| `message_attachments` | One row per file a vendor attached: the message, where it's stored, the file name, type and size. Owners can read their own; only the server adds them. |
| `inbound_failures` | Emails the webhook received but couldn't place: no reply address, or a token that matches no vendor. Keeps who, to whom, subject and when, never the message. Only the server can read it. |

### New columns on `messages`
| Column | Why |
|---|---|
| `body_raw` | The reply's full text, with the quoted history, in case the trimming ever cuts too much. |
| `from_name` | The sender's name ("Maria at Sweet Layers"), shown on the reply. |
| `email_message_id` | The email's Message-ID, so replies sent from the app (Slice 18b) thread in the vendor's inbox. |

### Storage
`message-attachments`: a private bucket at `{owner id}/{message id}/{n}-{file name}`. Owners can read files under their own id; only the server writes.

### Functions
| Function | Purpose |
|---|---|
| `record_vendor_reply(token, …)` | Server only. Finds the vendor by reply token (and locks it), adds the message, or does nothing if that email was already recorded. Then: Contacted (or Saved) becomes Replied, and a `vendor_reply` notification goes to the event's owner. Returns the details the webhook needs, or no row if the token matches nothing. |
| `mark_notification_sent(notification, channel)` | Server only. Records that a notification also went out by email (or push, later), once. |

## 4. API endpoints involved and their purpose

### `POST /api/webhooks/resend`
The first API Route since Stripe's webhook. Resend calls it for each received email:
1. **Check the signature** (headers `svix-id`, `svix-timestamp`, `svix-signature`) against the webhook's signing secret, and that it's under 5 minutes old. Otherwise 401.
2. **Ignore other events** (200).
3. **Find the reply token** among the recipients. None: keep it in `inbound_failures` (200).
4. **Read the email** from Resend (the webhook only says who and when): `GET /emails/receiving/{id}` with the Full access key.
5. **Trim the quoted history,** turning HTML into text if there's no text part.
6. **Record it** with `record_vendor_reply`. Unknown token: `inbound_failures` (200).
7. **Answer 200,** then, with Next.js `after()`: save the files and email the user.

If reading or recording fails, it answers **500**, and Resend tries again later. Settings: `RESEND_RECEIVING_API_KEY`, `RESEND_WEBHOOK_SECRET`, `EMAIL_REPLY_DOMAIN` and the service-role key; without them it answers 503.

### Resend's receiving API (called by the app)
- `GET /emails/receiving/{id}`: the text, HTML, sender (with name in `headers.from`), Message-ID and attachment list.
- `GET /emails/receiving/{id}/attachments`: a download link for each file (valid about an hour).

## 5. Files created or modified and why they are important

### Database
- `20261217120000_vendor_replies.sql`: the columns, tables, bucket, policies and `record_vendor_reply`.
- `20261218120000_notification_channels.sql`: `mark_notification_sent` (bug 2).

### Shared logic (`packages/core/src/inbound-email.ts`)
- `extractReplyText(text)`: removes Gmail, Outlook and Apple Mail quoted history, keeps answers written between quoted lines, never returns nothing.
- `htmlToText(html)`: for replies with no text part.
- `parseReplyToken`, `findReplyToken`, `parseEmailAddress`.
- `safeFilename`, `INBOUND_ATTACHMENTS` (10 files, 10 MB each), `buildReplyNotificationEmail`.

### Web app
- `lib/email/webhook-signature.ts`: signature checking, with no extra package.
- `lib/email/inbound-webhook.ts`: the webhook's steps, with everything it calls passed in, so it can be unit-tested with fakes (like the Stripe webhook).
- `lib/email/resend.ts`: `receivingSettings`, `getReceivedEmail`, `listReceivedAttachments`; `sendEmail` now allows no Reply-To and a category tag.
- `lib/vendor-replies.ts`: the real versions: the database calls, saving files, and the email to the user.
- `app/api/webhooks/resend/route.ts`: the route.
- `lib/site-url.ts`: the site's address for links in emails sent outside a page request.
- `lib/messages.ts` and `components/messages/conversation-list.tsx`: replies, sender names and file links (signed for an hour). The list moved out of the page so it can be previewed with sample data.
- `docs/email-setup.md` (step 8 and troubleshooting) and `.env.example`.

### Tests
- `packages/core/src/inbound-email.test.ts` (9).
- `tests/inbound-webhook.test.ts` (8).
- `tests/integration/vendor-replies.int.test.ts` (4).
- `e2e/inquiries.spec.ts`: the sending test continues with a vendor reply. `e2e/mock-resend.mjs` also stands in for Resend's receiving API.

## 6. Authentication flow step by step

There's no signed-in user in a webhook, so trust comes from the signature and the token:
1. **Is it from Resend?** The request must carry a valid signature made with the secret only Resend and the app know, from the last 5 minutes. A forged or replayed request gets 401.
2. **Which conversation?** The token in `reply+{token}@…` is 32 random characters, unique per vendor per inquiry, so it can't be guessed.
3. **Who owns it?** `record_vendor_reply` (service role) finds the event's owner from the token, never from anything the sender claims.
4. **Reading:** the user later reads messages, files and notifications as themselves, so Row Level Security shows only their own. File links are signed for one hour.

## 7. How the feature works from the user's perspective

1. **Jordan sent an inquiry** to Sweet Layers Bakery yesterday.
2. **Maria at Sweet Layers replies from Gmail** with a menu attached.
3. **Within a minute,** Jordan's bell shows "Sweet Layers Bakery replied to your inquiry", and an email with the start of the reply arrives.
4. **Clicking it opens Messages.** The conversation says "Replied", and opening it shows Jordan's email, then Maria's reply, signed "Maria at Sweet Layers", without the quoted email, with **Menu 2027.pdf** to download.
5. **In My vendors,** Sweet Layers is now **Replied**.
6. **If Maria writes again,** it joins the same conversation.

## 8. How the feature works technically

- **The webhook carries no message:** Resend's `email.received` event has only the email's id and who it's from and to. The app then reads the content with the Full access key.
- **Answer fast, finish after:** the reply is recorded before answering, so it's never lost; files and the email to the user happen in `after()`, once Resend has its answer.
- **Retries are safe:** the Resend email id is unique on `messages`, so a second delivery records nothing new and sends no second notification.
- **The right status code:** 500 when something can be retried (Resend reads, database errors); 200 for emails that will never match, so Resend doesn't retry them forever.
- **Quote trimming:** finds where the earlier email starts ("On … wrote:", even split over lines; Outlook's separator and From/Sent block; "-----Original Message-----"), then drops a trailing block of `>` lines. Answers between quoted lines stay.
- **Files:** skips inline images (logos and signatures), keeps up to 10, each up to 10 MB, numbered in the order the vendor attached them.

## 9. Security considerations implemented

- **Signature checking** with HMAC-SHA256, a constant-time comparison, and a 5-minute window against replays.
- **Unguessable reply tokens** decide which conversation a reply joins.
- **Server-only functions** record replies and notification channels; users can't add messages, files or notifications.
- **Private files:** a private bucket, owner-only reads, links that expire in an hour, and cleaned file names (no folders or odd characters).
- **Least privilege:** the sending key stays sending-only; the Full access key is used only to read received emails.
- **Privacy:** unmatched emails keep who and when, never the message.
- **HTML is never shown:** only text is stored and displayed.
- **Errors are logged with a reason,** never silently ignored (bug 2).

## 10. Tests added

**Unit tests: 9 new in core (233 in all)**
- Gmail (including a header split over two lines), Outlook (separator, From/Sent and Original Message), and Apple Mail replies.
- Answers between quoted lines kept; a fully quoted email returned whole; "On my way…" not mistaken for a quote.
- HTML to text; reply addresses (other domains, subdomains and short tokens refused); names; file names; the notification email.

**Unit tests: 8 new in the web app (29 in all)**
- Signatures: valid, several at once, changed body, wrong secret, too old, wrong version, missing header.
- The webhook: refuses unsigned, ignores other events, trims the quote, uses HTML when there's no text, does nothing more for a repeat, keeps unmatched emails (without the message), answers 500 to retry, and still emails the user if a file fails.

**PGlite checks: 26 for replies (Slice 14–16 checks still pass)**
- Users and visitors can't record replies; unknown tokens record nothing; a repeat isn't added twice and doesn't notify again.
- Replied status (Confirmed stays), one notification to the owner only, later replies in the same conversation, removed vendors still work, blank subjects.
- Attachments, storage and `inbound_failures` access; `mark_notification_sent` is server-only, records once, ignores unknown channels.

**Database integration test (`vendor-replies.int.test.ts`, local Supabase): 4**
1. Only the server records replies.
2. The same reply twice at once is stored once; Replied; only the owner is notified.
3. An unknown token records nothing.
4. Vendors' files are private to the owner; users can't upload or read failures.

**Browser test (desktop and phone)** continues the sending test:
- A forged signature is refused, the reply is accepted, a repeat changes nothing, and an unknown address is set aside.
- The reply is stored without the quote; the file is saved; the user's email is sent and the notification is marked as emailed.
- The vendor is Replied; Messages shows the reply, sender name and a working file link; accessibility check; the notification opens Messages.

**Local checks:** a throwaway preview of the conversation list (never committed) with sample replies and long file names, on desktop and phone: no accessibility problems, no sideways scrolling, file links at least 44 px tall.

## 11. Bugs encountered

1. **Replies didn't appear on the live site:** Resend's deliveries got 500 and nothing was saved.
2. **The reply email wasn't recorded on the notification:** the email arrived, but the notification never showed it was emailed, and nothing was logged.
3. **The browser test's unmatched email got 500:** the test never gave that email to the stand-in Resend server.
4. **The browser test counted 3 messages instead of 2:** the reply's file list is a list inside the message.
5. **The browser test clicked an ambiguous button:** the notification's Mark read and Delete buttons mention the reply too.
6. **Three PRs were merged before CI was green,** and the browser tests can only run in CI (they need the local Supabase stack), so each test fix took a round trip.

## 12. How the bugs were fixed

1. **The receiving key had Sending access,** so Resend refused the app's request to read the reply. The founder gave it Full access, and the next delivery worked. The 500 was by design: Resend kept the reply and retried. The setup guide's troubleshooting now names `restricted_api_key`.
2. **The server can't update notifications directly:** Slice 12 locked the table so only database functions write to it. A server-only `mark_notification_sent` function now records it, and a failure is logged instead of ignored.
3. The test now gives the stand-in server that email first.
4. The test counts only the conversation's own items (`:scope > li`).
5. The test clicks the "Unread: …" button inside the Notifications list, like the notification tests do.
6. Each fix waited for CI after that; branch protection on `main` would enforce it.

## 13. Key technical decisions and why they were chosen

- **Webhook, then read:** follows Resend's design (no message in the event), and the Full access key never leaves the server.
- **Signature checking without a package:** a few lines with Node's crypto, fully unit-tested, one less dependency.
- **The webhook's steps take their dependencies as arguments:** fast unit tests with fakes, like the Stripe webhook.
- **Record first, then `after()`:** the reply is safe before Resend gets its answer; slow work (files, email) doesn't risk a timeout.
- **500 versus 200 on purpose:** retry what can succeed later, keep aside what never will.
- **Trim, but keep the full text:** the conversation stays readable, and nothing is lost if the trimming is wrong.
- **Text only, no HTML stored or shown:** simpler and safer.
- **Files copied into our own storage:** Resend's links expire after an hour, and access then follows the app's own rules.
- **Test on the live site:** preview sites are behind Vercel's sign-in, so Resend can't reach them.

## 14. What I learned from this slice

- **An API key's permission level matters,** and the error shows up far from where the key is set. Checking the provider's delivery log (status code) found it in one step.
- **A locked-down table needs a function for every writer,** including the server. Ignored errors hid that; now they're logged.
- **Webhooks need the exact final address:** a redirect from `kimsplanner.com` to `www` would break deliveries.
- **Status codes are a contract with the sender:** 500 means "try again", 200 means "done", so the choice decides what's retried.
- **Locators must match the page's structure:** nested lists and several buttons naming the same thing tripped three test steps.
- **Merging before CI is green costs more time than waiting.**

## 15. Resume talking points

- Built inbound email processing for vendor replies: a signed webhook (HMAC-SHA256, replay window), retrieval through Resend's receiving API, quote stripping for Gmail, Outlook and Apple Mail, and private attachment storage in Supabase.
- Designed reply recording as an idempotent, server-only PostgreSQL function that matches unguessable reply tokens, updates vendor status and notifies the owner, with deliberate 200/500 responses so the provider retries only what can succeed.
- Diagnosed two production issues (an under-permissioned API key and a silently refused update to a locked table) from the provider's delivery log and database checks, and added logging so failures can't be silent.

## 16. Interview talking points

**"How do you make sure a webhook is really from the provider?"**
I check its signature: an HMAC-SHA256 of the id, timestamp and raw body with a secret only Resend and the app know, compared in constant time, and only within 5 minutes so it can't be replayed later.

**"What if the same webhook arrives twice?"**
The provider's email id is unique in the messages table, so the second insert does nothing, and the function reports that it was already recorded. No second notification, no second email.

**"How do you know which conversation a reply belongs to?"**
Every vendor gets their own reply address with a random 32-character token, so the To address identifies the conversation. Matching on subjects or senders would break when vendors change the subject or reply from another address.

**"Tell me about a bug."**
Replies weren't showing up. The webhook answered unsigned requests with 401, so it was live and configured, and the database had nothing, so deliveries were failing before saving. Resend's delivery log showed 500, and the API keys page showed the receiving key had Sending access. Reading received emails needs Full access. Changing it fixed it, and Resend retried the reply on its own.

**"What would you improve?"**
- Branch protection on `main`.
- Unread markers and the two-pane hub (Slice 18).
- Show a reply's images inline, not just as downloads.
- An admin page for `inbound_failures`.
