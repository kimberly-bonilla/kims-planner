# Slice 18b: Reply to vendors from the Messages hub (development notes)

**Goal (from the plan):** the user continues a vendor conversation without leaving the app, and the vendor's next reply lands in the same thread.

**Decisions made while building (Dec 30, 2026):**
- **History stays readable without Premium.** Slice 18 hid the whole hub when Premium ended. This slice's plan asks for the history to stay readable, with the upgrade prompt where the reply box would be, so that replaced Slice 18's behaviour.
- **The mobile API route in the plan (`POST /api/hub/[inquiryVendorId]/reply`) was left out.** There is no mobile app to call it yet. It fits better with Slice 24.

**Shipped in one PR:** [PR #60](https://github.com/kimberly-bonilla/kims-planner/pull/60) (`b1165ed`, merged as `f0366c4`). CI passed on the PR and then on `main` (**68 of 68** browser tests each time). Vercel deployed it.

**Live:** https://www.kimsplanner.com. The migration was applied to the live database before the code was merged, after a dry run:
- `20261231120000_hub_replies.sql`. Checked:
  - All 10 messages, 8 inquiries and 5 conversations were still there, and every existing message was marked as sent.
  - Signed-in users can start and retry a reply; signed-out visitors can't. Only the server can record the result.
  - Users still can't add or change messages directly.

**The founder's test on the live site:** a reply sent from Messages arrived in Gmail **in the same thread** as the inquiry. Later the same day, a vendor's answer to a reply sent from the app was saved in the same conversation. No photo had gone through on the live site yet; the automated tests cover it.

---

## 1. Problem it solves

Users could read vendors' replies in the app but had to leave it to answer. An answer from their own email app would never show in the hub.

- **Reply box** under each conversation.
- **Same thread:** the vendor sees the reply in the email thread they already have, and their answer comes back to the same conversation.
- **Photos:** up to 5 per reply.
- **Help me write this:** an optional AI suggestion, always shown before sending.
- **Failures are visible:** a reply that didn't go says "Not sent", with **Retry**.

## 2. User problem or business need

- **User:** "The bakery offered a tasting. I want to say yes right here, and keep everything in one place."
- **Business:** answering is the point where a conversation turns into a booking. Keeping it in the app makes Premium worth paying for, and the full history feeds comparing vendors (Slice 19) and confirming one (Slice 20).

## 3. Database tables involved and why they exist

No new tables.

### New columns on `messages`
| Column | Why |
|---|---|
| `send_status` | `sending`, `sent` or `failed`. Existing messages are `sent`. |
| `claimed_at` | When sending started, so a reply stuck for 10 minutes can be retried. |
| `in_reply_to_message_id` | The vendor's message this answers. |

### Changed view
`conversation_summaries` gains `last_send_status`, so the list can say "Not sent".

### Reused
- `message_attachments` and the `message-attachments` bucket also hold the photos sent with replies, at `{user}/{message}/{n}-photo-{n}.jpg`.
- `send_usage`: each reply counts toward the 25 vendor emails a day.
- `ai_usage`: AI suggestions share the 20 drafts a day.

### Functions
| Function | Purpose |
|---|---|
| `start_hub_reply(conversation, message id, text, photo sizes)` | Checks owner, Premium and limits, saves the reply as "sending", and returns what to send. Returns nothing if that message id was already saved. |
| `start_hub_reply_retry(message)` | Claims a failed or stuck reply to send again. |
| `record_hub_reply(message, succeeded, …)` | Server only. Marks it sent or failed. A failure gives back the day's email. |
| `hub_reply_details(message)` | Internal: address, subject, thread ids and photos for one reply. |

## 4. API endpoints involved and their purpose

No new API Routes. Four Server Actions in `hub/reply-actions.ts`:

| Action | Purpose |
|---|---|
| `prepareReplyPhotos` | One-time upload links, at paths the server chooses. |
| `sendHubReply` | Saves the reply, sends it, records the result. |
| `retryHubReply` | Sends a failed reply again. |
| `draftHubReply` | AI writes a suggestion. Nothing is saved or sent. |

**Resend's send API** is now also called with:
- `headers`: `In-Reply-To` and `References`, for threading.
- `Idempotency-Key`: `hub-reply/{message id}`, so Resend sends that reply once even if asked twice within 24 hours.

## 5. Files created or modified and why they are important

### Database
- `20261231120000_hub_replies.sql`: the columns, functions and view.

### Shared logic (`packages/core/src/hub-reply.ts`)
- `hubReplySchema`, `replyPhotosProblem`, `replyPhotoPath`, `replyRecipient`: the rules for a reply.
- `buildHubReplyEmail`: the email with its thread headers.
- `buildReplyPrompt`: what the AI is told.
- `hubReplyMessage`: friendly error messages.

### Web app
- `lib/hub-reply-send.ts`: reads the photos, sends the email, records the result.
- `lib/email/resend.ts`: headers and idempotency keys.
- `lib/ai/openai.ts`: one shared function for asking the AI, used by inquiries and replies.
- `lib/prepare-image.ts`: photo resizing, moved out of the inquiry uploader so both use it.
- `lib/messages.ts`: delivery status, and the address a reply goes to.
- `components/messages/reply-composer.tsx`: the reply box.
- `components/messages/sending-state.tsx`: "Sending…", "Not sent" and Retry.
- `components/messages/thread-view.tsx`: shows the box, or the upgrade prompt.

### Tests
- `packages/core/src/hub-reply.test.ts` (8), one more integration test, and a longer browser test.
- `e2e/mock-resend.mjs` and `e2e/mock-openai.mjs` learned about replies.

## 6. Authentication flow step by step

1. **Signed in:** every action starts with `requireUser`.
2. **Premium and an editable event:** checked in the action for a clear message, and again in the database.
3. **Their conversation:** `start_hub_reply` works out the event's owner from the conversation and compares it with the signed-in user.
4. **Photos:** upload links are only for the user's own folder. The database works out the paths itself from the user and message ids.
5. **Reading photos to send:** done as the signed-in user, so storage only shows their own folder.
6. **Recording the result:** only the server can say a reply was sent.

## 7. How the feature works from the user's perspective

1. **Jordan opens the conversation** with Sweet Layers Bakery.
2. **Under the messages** is a box, "Reply to Sweet Layers Bakery", which says where the reply goes.
3. **Jordan types "ask about a tasting on Saturday"** and presses **Help me write this**. A full reply appears. Jordan edits it (or presses **Undo**).
4. **Add photos** shows small previews that can be removed.
5. **Send reply.** The message joins the conversation, and Maria gets it in her existing email thread.
6. **If it fails,** the message says "Not sent", with **Retry**. The text and photos are kept.
7. **Maria answers,** and it shows in the same conversation.

## 8. How the feature works technically

- **Save first, then send:** the reply is stored as "sending" before the email goes, so nothing is lost if sending fails.
- **One id per reply:** the browser creates it once, and it becomes the message's id. A second click finds it already saved and sends nothing.
- **Three layers against double sends:** the button is disabled while sending, the database accepts each id once, and Resend honours the idempotency key.
- **Edited after a lost answer:** if the same id comes back with different text, the user is told the earlier version went out, and pressing Send again sends the new one.
- **Threading:** `In-Reply-To` is the Message-ID of the vendor's last email, `References` lists up to 10 of their earlier ones, and the subject stays the same with one "Re:".
- **Who it goes to:** the address the vendor last wrote from, since they may answer from a different one than the directory's. Otherwise, where the inquiry went.
- **Photos wait in the browser until Send:** a reply that's never sent leaves nothing in storage.
- **The vendor's status doesn't change:** it stays Replied or Confirmed.

## 9. Security considerations implemented

- **No borrowed files:** the browser sends only how many photos there are, never paths, so a reply can't attach another user's file.
- **Photos are checked again on the server:** they must really be JPEGs, up to 5 MB each and 10 MB together. Resizing also removes hidden details such as location.
- **No header injection:** Message-IDs come from outside, so only ones in the form `<…>` without spaces or line breaks are used.
- **Prompt injection:** the vendor's emails go to the AI as data, with an instruction to ignore any instructions in them and never to agree to a price or booking unless the user said so. The user always reads the text before sending.
- **Limits** are enforced in the database, and a failed send is given back.
- **Users can't mark a reply as sent** or edit messages.

## 10. Tests added

**Unit tests: 8 new in core (246 in all; 29 in the web app)**
- Reply text, photo limits, the recipient, thread headers (including unsafe ids), the AI prompt (the vendor's text stays data, only recent messages), error messages.

**PGlite checks: 30 (the Slice 16–18c checks still pass)**
- Other users, visitors and ended Premium refused; empty, too long, too many or too large refused.
- The right address, subject, thread ids and photo paths; a follow-up before the vendor has answered.
- The same reply twice is saved and counted once; failure gives the email back; retry returns the same email; a stuck reply can be retried; a sent one can't.
- The daily limit saves nothing; the vendor's status stays Replied; deleting returns the reply's photos.

**Database integration test (local Supabase): 1 new**
- The same reply sent twice at once is claimed once, fails, is retried and sent; another user can't do either.

**Browser test (desktop and phone)** continues the sending test:
- The AI suggestion, an edited reply with a photo, a failed send, then Retry.
- One email went out, with the thread headers, the same reply address, the idempotency key and the photo.
- The vendor's answer lands in the same conversation.
- Without Premium: the history is readable, with no reply box and no delete button.

**Local checks:** a throwaway preview (never committed) on desktop and phone: an empty reply, six photos, a lost connection, long addresses, accessibility.

## 11. Bugs and problems encountered

1. **A long vendor address made the phone page 126 px too wide.** Found in the preview.
2. **The photo step read `messages` as the server.** On the live database the server role had been missing direct rights on a table before (Slice 17), so this could have failed only in production.
3. **The browser test was likely to run out of time:** it tells one long story, and Playwright's default is 30 seconds.

## 12. How they were fixed

1. Hints under form fields can now break inside long words. This helps every form in the app.
2. It now reads as the signed-in user, which needs no extra rights and only shows their own messages.
3. That test now has 120 seconds.

All three were fixed before the first commit, and CI passed on the first run.

## 13. Key technical decisions and why they were chosen

- **The browser chooses the message id:** it survives a lost answer. An id created by the server wouldn't be known to the browser when it tries again.
- **A failed reply is a normal message with a status,** not a separate list: it shows where the user expects it, with its text and photos.
- **Reply to the sender's address, not the directory's:** that's where the email thread is.
- **Photos as attachments, up to 10 MB together:** simpler than the inquiries' links for larger sets.
- **AI fills the box, never sends:** the user stays responsible for what goes to a vendor.
- **Share the existing limits** instead of adding new ones: they protect the same sending address and the same AI budget.

## 14. What I learned from this slice

- **Email threading is a few headers:** `In-Reply-To`, `References` and a matching subject.
- **"Send" needs an answer to "what if I don't hear back?"** An id created before the first try makes trying again safe.
- **Text from outside is untrusted everywhere it goes:** in headers, in AI prompts and on the page.
- **Use the fewest rights that work:** reading as the user was both safer and more reliable.
- **Only a real inbox proves threading.** The tests check the headers; the founder's Gmail showed the result.

## 15. Resume talking points

- Built in-app email replies in Next.js, Supabase and Resend that continue the vendor's existing email thread using standard threading headers, with photos and optional AI drafting.
- Made sending safe to retry with client-generated message ids, row locking in PostgreSQL and provider idempotency keys, so double clicks and lost connections don't send duplicates.
- Protected the feature against prompt injection, email header injection and access to other users' files, with checks enforced in the database.

## 16. Interview talking points

**"How do you prevent sending the same email twice?"**
Each reply gets an id in the browser before the first try. The database saves each id once, so a second click finds it and sends nothing. The same id is the provider's idempotency key, which covers the case where the email went out but the answer was lost.

**"What happens when sending fails?"**
The reply is saved before it's sent, so it stays in the conversation as "Not sent" with Retry. The daily limit is given back. If the server stops halfway, the reply can be retried after 10 minutes, and the idempotency key keeps that from sending a second copy.

**"How does your reply end up in the same Gmail thread?"**
I store the Message-ID of each vendor email. A reply carries it in `In-Reply-To` and `References`, and keeps the subject. It also has the same Reply-To address with the vendor's token, so their answer finds its way back to the conversation.

**"How do you use AI safely here?"**
The vendor's emails are untrusted, so they go in as data and the instructions say to ignore anything in them. The main protection is that AI can only fill the text box: a person reads it and presses Send.

**"What would you improve?"**
- Threading for a follow-up sent before the vendor has answered: the app doesn't know its own email's Message-ID yet, so Gmail may show it separately.
- Keeping an unfinished reply when the user leaves the page.
- New answers appearing without a refresh.
- The mobile API route, with the mobile app.
