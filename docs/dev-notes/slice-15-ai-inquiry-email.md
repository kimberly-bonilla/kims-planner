# Slice 15: AI-drafted inquiry email, review, edit and approve (development notes)

**PRD requirements:**
- **OUT-4:** AI writes one professional email from the inquiry.
- **OUT-5:** the user reviews, edits and approves it before anything is sent.
- **INT-5 / INT-7:** OpenAI is called from the server only; the key never reaches the browser.
- **NFR-6:** a per-user daily limit keeps AI costs predictable.
- **TEC-5:** the prompt is built by a pure, tested function.

**Founder decisions (Dec 13–14, 2026):**
- **OpenAI, `gpt-5.4-mini`.** The founder's OpenAI project allows only that model, so `OPENAI_MODEL=gpt-5.4-mini`.
- **A restricted API key** with only Responses: Write, in its own OpenAI project, with a **$5 monthly spend limit**.
- **Settings for Production and Preview** in Vercel, so each PR's preview can be tested with real AI before merging.
- **20 AI drafts per user per day** (proposed in the slice, kept by the founder).

**Shipped in one PR:**
- **PR #46** (`ccdb517` and `1011650`, merged as `b37405b`): the slice, then a clearer error log added while setting up OpenAI. CI on the PR and then on `main` passed every step: **66 of 66** browser tests each time, no retries. Vercel deployed both.

**Live:** https://kims-planner-kimberlyb.vercel.app. The migration `20261213090000_inquiry_email_drafts.sql` was applied to the live database before the merge (after a dry run showed it was the only one missing). Checked:
- `ai_usage` has Row Level Security and one policy: users read only their own row. Signed-in users can't insert or update it; signed-out visitors can't read it.
- `use_ai_quota` and `approve_inquiry` are `security definer`, callable by signed-in users, not by signed-out visitors. `refund_ai_quota` is callable only by the server (service role).
- The daily limit is 20. Users can update the draft email columns, but still not the approved text or the status.
- The migration is recorded as applied.

**The founder's test on the preview:** an inquiry to a baker for a birthday party in Bradford on July 29, 2027. The AI email named the event, date, city, guest count and CA$800 budget, described the pink and green cake from the notes, listed all four questions in order and was signed "Kimberly". Approving locked it and showed "Approved. Nothing has been sent yet."

---

## 1. Problem it solves

Slice 14 collected everything a vendor needs to know, but the user still had to turn it into an email. Slice 15 writes that email:

- **Write my email:** one click turns the event details, notes, questions and photos into a polished email.
- **Edit:** the user changes anything; edits save as they type.
- **Write a new version:** asks first, because it replaces their edits.
- **Approve:** shows exactly which vendors it will go to, then locks the email. Sending is Slice 16.
- **Write it myself:** always possible, and the fallback when AI isn't set up.

## 2. User problem or business need

- **User:** "I know what I want to ask, but I don't want to spend twenty minutes writing a professional email."
- **Business:** the AI email is the heart of Premium's Vendor Outreach. It has to be good, safe and cheap: a daily limit, a capped answer length and a spend limit on the OpenAI account keep the cost per user to cents.

## 3. Database tables involved and why they exist

### New table
| Table | Why |
|---|---|
| `ai_usage` | One row per user, day (UTC) and kind (`inquiry_draft` for now; Slice 21a's chat will add another). `count` is how many AI uses they've had that day. |

### Columns now used
| Column on `inquiries` | Why |
|---|---|
| `draft_email_subject`, `draft_email_body` | The email being edited: the AI's text, then the user's changes. The user can update these on their own drafts. |
| `approved_email_subject`, `approved_email_body` | The text the user approved. Only `approve_inquiry` writes them. Slice 16 sends this. |

### Functions
| Function | Purpose |
|---|---|
| `ai_daily_limit(kind)` | 20 for `inquiry_draft`. Mirrored by `AI_DAILY_LIMITS` in core; an integration test checks they match. |
| `use_ai_quota(kind)` | Uses one of today's AI drafts if one is left, in one atomic statement (`insert … on conflict do update … where count < limit`). Returns true or false. |
| `refund_ai_quota(user, kind)` | Gives one back after an AI error, never below zero. Service role only: a user who could call it could refund forever. |
| `approve_inquiry(inquiry, subject, body)` | Locks the row, checks it's the user's editable draft, trims the text (spaces, tabs and new lines), checks 1–200 and 1–10,000 characters and that vendors remain, then stores the approved text and sets the status to approved. |

## 4. API endpoints involved and their purpose

No API Routes yet. Server Actions in `inquiries/actions.ts`:

| Action | Purpose |
|---|---|
| `draftInquiryEmail(eventId, inquiryId)` | Checks Premium and the read-only rule, uses one daily draft, builds the prompt, calls OpenAI, saves the result as the draft. On an AI error, refunds the draft and returns "Try again". |
| `saveEmailDraft(eventId, inquiryId, subject, body)` | Autosave for the editor. Empty is allowed while editing. |
| `approveInquiry(eventId, inquiryId, subject, body)` | Checks the text with `emailDraftSchema`, then calls `approve_inquiry`. |

The plan's `POST /api/inquiries/[id]/draft` (for the mobile app) moved to Slice 24, which builds all the mobile routes with token sign-in.

### OpenAI
`lib/ai/openai.ts` (server only) calls the **Responses API** (`POST /v1/responses`) with `fetch`, no SDK:
- `instructions` and `input` from `buildInquiryPrompt`.
- `text.format`: a strict JSON schema, `{ subject, body }`.
- `max_output_tokens: 4000`, `store: false`, a 45-second timeout.
- Settings: `OPENAI_API_KEY` and `OPENAI_MODEL` (both needed, or AI is off), and `OPENAI_BASE_URL` (tests point it at a stand-in).
- The answer must be `status: "completed"`, valid JSON, and pass `emailDraftSchema`, or it counts as an error.

## 5. Files created or modified and why they are important

### Database
- `20261213090000_inquiry_email_drafts.sql`: `ai_usage`, the quota functions, the draft-email grant and `approve_inquiry`.

### Shared logic (`packages/core/src/inquiry-email.ts`)
- `buildInquiryPrompt(input)`: the instructions (tone, facts only, every question as a numbered list, sign-off) and the input (event facts, attachments, notes, questions). Snapshot-tested.
- `emailDraftSchema`, `AI_EMAIL_JSON_SCHEMA`, `AI_DAILY_LIMITS`, `AI_DRAFT_MAX_OUTPUT_TOKENS`.
- `inquiryStep(status, hasDraft)`: Details → Draft → Review → Sent.
- `aiLimitMessage`, `inquiryEmailMessage`: friendly messages.

### Web app
- `lib/ai/openai.ts`: settings and the OpenAI call (above).
- `lib/inquiries.ts`: loads the draft and approved email with the inquiry.
- `components/inquiries/email-draft-editor.tsx`: the email section, with the approve dialog built in.
- The builder page: the step indicator follows the inquiry; approved inquiries show "Your approved email" read-only.
- `.env.example`: documents `OPENAI_API_KEY` and `OPENAI_MODEL`.

### Tests
- `packages/core/src/inquiry-email.test.ts` (6, with a snapshot).
- `tests/integration/inquiry-email.int.test.ts` (4).
- `e2e/inquiries.spec.ts` (1 new test) and `e2e/mock-openai.mjs`, the stand-in OpenAI server.
- `playwright.config.ts`: starts the stand-in and passes its address to the app.

## 6. Authentication flow step by step

**Writing the email**
1. The action calls `requireUser()` and validates the ids.
2. It checks Premium and that the event is editable.
3. It reads the inquiry as the user (RLS: their own) and checks it's a draft.
4. `use_ai_quota` uses one of the user's own drafts (it reads `auth.uid()`, so nobody can use another person's).
5. The server calls OpenAI with the key from its environment. The browser only ever sees the result.
6. The result is saved as the user, so the update policy applies.
7. On an AI error, the server refunds the draft with the service-role client.

**Approving:** `approve_inquiry` repeats every check in the database, so calling it directly can't approve someone else's inquiry or an empty email.

## 7. How the feature works from the user's perspective

1. **Kimberly finishes the details** for a birthday cake inquiry and scrolls to **Your email**.
2. **She clicks Write my email.** "Writing your email…" shows, and a few seconds later the subject and message appear. The steps move to **Draft**.
3. **She edits a line.** "All changes saved" appears after a moment; reloading keeps it.
4. **Write a new version** asks "Write a new version?", warning it replaces her changes. She keeps hers.
5. **Approve email** opens a dialog listing the vendors. She approves; the steps move to **Review**, and the page shows her approved email with "Nothing has been sent yet."
6. **If the AI fails,** she sees "We couldn't write the email just now. Your details are saved." with **Try again**.
7. **After 20 drafts in a day,** she sees the limit message, and can still write the email herself.

## 8. How the feature works technically

- **Prompt and data are separate:** the instructions say how to write; the user's notes and questions go in the input, and the instructions say to ignore any instructions inside them.
- **Structured output:** a strict JSON schema means the answer is always `{subject, body}`, then checked again with Zod.
- **Counting before calling:** using a draft before the AI call means two quick clicks can't both take the last one. Refunding on errors keeps that fair.
- **Reasoning models:** `gpt-5.4-mini` thinks before writing, and those tokens count toward `max_output_tokens`. The cap is 4,000 so the email isn't cut off.
- **Editor state:** the editor keeps the text in React state and autosaves 1.2 seconds after typing stops, warning before closing the tab with unsaved edits. A failed AI call never clears it.
- **Tests never call OpenAI:** Playwright starts `mock-openai.mjs`, which writes a predictable email from the prompt and fails when the notes contain `MOCK_FAIL`.

## 9. Security considerations implemented

- **The key stays on the server:** `server-only` module, not `NEXT_PUBLIC_`; the browser test checks the page doesn't contain it.
- **A restricted key** (Responses: Write only) in its own OpenAI project, with a spend limit.
- **The daily limit lives in the database,** counted atomically; users can read their count but not change it.
- **The refund is server-only.**
- **Approval is a database function** with every check, and the approved text and status can't be written directly.
- **Prompt injection:** the worst case is a strange email in the user's own draft, which they review before approving. The instructions also tell the model to ignore instructions in the notes.
- **The output is checked** against limits before it's saved, and shown as plain text.
- **Logs** say why OpenAI refused (code and message), except for 401, whose message quotes part of the key.

## 10. Tests added

**Unit tests: 6 new (core now 219)**
- The full prompt (snapshot): event type and date, city, venue, guests, budget, attachments, notes, numbered questions, sender.
- Missing details left out; no name means "the client"; "DJ" stays capitalised; singular counts.
- `emailDraftSchema` trimming and limits; `inquiryStep`; the limit message.

**PGlite checks: 28**
- 20 drafts, the 21st refused; unknown kinds refused; signed-out visitors refused.
- Users can't refund, insert or update usage; the server can refund, never below zero; each user has their own count.
- Draft text: owner only, approved text still blocked, length limits.
- Approve: other users, empty subject or body, too long, lapsed Premium, twice, no vendors left; the stored text is the user's, trimmed.

**Database integration tests (`inquiry-email.int.test.ts`, local Supabase): 4**
1. 23 requests at once: exactly 20 succeed, and the limit matches the app's.
2. Only the server refunds; users can't change their count or see others'.
3. The owner edits the draft; others can't; approved text is blocked.
4. Approval stores the user's trimmed text, locks the inquiry, and sends nothing.

**Browser test (desktop and phone)**
- An AI error keeps the details and offers Try again; Try again writes the email.
- The email mentions the event and date and the questions, signed with the user's name; the key isn't on the page.
- Edits survive a reload; "Write a new version" asks first.
- Approve lists both vendors and stores the edited text (checked in the database); nothing is sent.
- The daily limit shows its message, and "I'll write it myself" still works.
- Accessibility checks on the editor and the dialog.

**Local checks:** a throwaway preview of the editor (never committed) on desktop and phone: no accessibility problems, no sideways scrolling, no console errors, both dialogs correct.

## 11. Bugs encountered

1. **Approving kept a trailing new line:** Postgres `btrim(text)` only trims spaces.
2. **The output cap was too small for reasoning models,** found before testing: 2,000 tokens could run out while the model was still thinking.
3. **OpenAI answered 404 on the preview,** first with `gpt-5-mini`, then again after the setting changed.
4. **The log only said "OpenAI answered 404",** which didn't say which model OpenAI received.
5. **`supabase db push` refused to apply the migration** without an extra confirmation flag when run by an agent.

## 12. How the bugs were fixed

1. `btrim(x, E' \t\r\n')`. A PGlite check caught it.
2. Raised `max_output_tokens` to 4,000 (still under a cent per draft).
3. The founder's OpenAI project allows only `gpt-5.4-mini`; `OPENAI_MODEL` was changed to that. The second 404 went away with a fresh preview build, since Vercel only reads settings when it builds.
4. The log now includes OpenAI's error code and message.
5. Re-ran with `--yes` after the founder had approved applying it.

## 13. Key technical decisions and why they were chosen

- **`fetch`, not the OpenAI SDK:** one endpoint, no new dependency, and easy to point at a stand-in.
- **The Responses API with a strict JSON schema:** a reliable `{subject, body}` shape without parsing free text.
- **The model from an environment variable:** the founder's account decides which models are allowed, and it can change without code.
- **Count first, refund on error:** fair to users, and no way around the limit with fast clicks.
- **A limit in the database, not memory:** works across Vercel's many server instances.
- **"Write it myself" always available:** the feature still works if AI is off, out of credit or at the limit.
- **A stand-in OpenAI in tests:** CI is free, fast and predictable, and can test failures.
- **Approval locks the email:** the text the user approved is what Slice 16 sends.
- **The mobile route waits for Slice 24.**

## 14. What I learned from this slice

- **An API key's project decides which models it can use,** and a refused model comes back as 404, not 403.
- **Vercel settings apply on the next build:** after changing one, redeploy before testing.
- **Error logs should carry the provider's reason:** "404" alone led to guessing; the code and message would have named the model.
- **Reasoning models spend output tokens on thinking,** so caps must allow for it.
- **Testing AI features** works best with a stand-in server that is predictable and can fail on demand.

## 15. Resume talking points

- Built an AI email-drafting feature on the OpenAI Responses API with structured JSON output, a pure snapshot-tested prompt builder, and server-only key handling in Next.js Server Actions.
- Enforced per-user daily AI limits in PostgreSQL with an atomic upsert, server-only refunds on provider errors, and a database function for approval, covered by 28 PGlite checks, concurrency integration tests and end-to-end tests against a mock OpenAI server.
- Debugged a production configuration issue (model access per OpenAI project) and improved observability by logging the provider's error codes.

## 16. Interview talking points

**"How do you stop users running up your AI bill?"**
A daily limit per user in the database, counted with one atomic statement so concurrent requests can't go past it. A cap on the answer length. A spend limit on the OpenAI project. And a restricted key that can only create responses.

**"What happens when OpenAI fails?"**
The user sees "Try again", their details and any text they'd written stay, and the server gives their draft back, so errors don't use up the limit. The log says OpenAI's reason.

**"How do you test something non-deterministic like an LLM?"**
I test what I control: the prompt is built by a pure function with a snapshot test, the output is validated with a schema, and the browser tests use a stand-in OpenAI server that answers predictably and can fail on demand.

**"Tell me about a bug."**
The preview kept saying "couldn't write the email". The database showed drafts being counted then refunded, so the call reached OpenAI. The log said 404. The OpenAI project only allowed `gpt-5.4-mini`, not `gpt-5-mini`. I also made the log include OpenAI's error message, so next time it names the problem.

**"What would you improve?"**
- Branch protection on `main`.
- Let the user unlock an approved email before it's sent.
- Show how many AI drafts are left today.
- Describe the photos to the AI (image input) instead of only counting them.
