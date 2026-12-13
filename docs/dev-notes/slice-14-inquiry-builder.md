# Slice 14: Inquiry builder with inspiration photos (development notes)

**PRD requirements:**
- **OUT-1:** a Premium user chooses several saved vendors in one category to contact at once.
- **OUT-2:** the inquiry holds the event details, the user's notes and their questions.
- **OUT-3:** inspiration photos and colour palettes can be added.
- **PRM-1:** free users see what Premium adds instead of the feature.
- **NFR-3 / TEC-2:** the rules are enforced in the database, including file storage.

**Founder decisions (Dec 12, 2026):**
- **Free users contact vendors from their own email.** The email link on a vendor's profile opens their default email app (Apple Mail, Outlook, Gmail…) with a message already written. Sending from the app stays a Premium feature.
- **The default email app is the right place to open it,** not a Gmail-only link, because people use different email apps.

**Shipped across four PRs:**
- **PR #41** (`c6cb1e2` and `d9bdcf0`, merged as `4402434`): the inquiry builder, then the prefilled email link. Merged before CI finished; CI then failed on the PR and on `main` because CI didn't run Supabase's file storage (see Bugs). Lint, type check, unit tests, the earlier database tests and 5 of the 8 new inquiry tests passed; the browser tests didn't run.
- **PR #42** (`85a1d0c`, merged as `3ac1244`): CI now starts Supabase storage. Merged before CI finished. The database tests, including real photo uploads, then passed, and 61 browser tests passed. The new Premium inquiry test failed on desktop and phone, and the free-plan test passed only on retry: both were test problems (see Bugs).
- **PR #43** (`491d9f3`, merged as `a469264`): fixes both tests. Merged before CI finished; CI then passed on the PR and on `main` (62 and 63 browser tests passed). The photo step now passes on desktop and phone. One check was still flaky (passed on retry), see Bugs.
- **PR #44** (`269e4e1`, merged as `23536a9`): the test waits for the server's confirmation of each save. Merged before CI finished; CI then passed cleanly on the PR and on `main`: **64 of 64** browser tests, no retries.

**Live:** https://kims-planner-kimberlyb.vercel.app. The migration `20261212180000_inquiries.sql` was on the live database before the merge (the founder applied it while testing). Its 52 recorded statements match the committed file exactly. Checked:
- `inquiries`, `inquiry_vendors` and `inquiry_attachments` exist with Row Level Security on. Signed-out visitors have no access.
- Signed-in users can read all three. They can update only a draft's `event_details`, `notes` and `questions`, add attachments only by `inquiry_id`, `storage_path` and `kind`, and delete drafts and attachments. They can't insert inquiries or inquiry vendors directly.
- 13 policies (10 on the tables, 3 on storage) all use the new helper functions.
- Seven new functions are `security definer` and closed to signed-out visitors. The attachment-limit trigger function isn't callable by anyone, and its trigger is on.
- The `inquiry-attachments` bucket is private, 5 MB, JPG, PNG and WebP only.
- The founder's test draft (2 vendors, 2 photos) was stored and shown correctly.

---

## 1. Problem it solves

Until now, contacting vendors meant one email at a time, outside the app, typing the same details and questions again for every baker or photographer. Slice 14 is the first part of AI Vendor Outreach, Premium's main feature:

- **Choose several saved vendors from one category** and start one inquiry to all of them.
- **Build the inquiry:** event details filled in from the event, notes, a starter list of questions for that category, and up to 10 inspiration photos or colour palettes.
- **Drafts save themselves** and can be finished later or deleted.
- **Free users** see the Premium prompt, and their vendor emails now open with a ready-written message.

Writing the email (Slice 15) and sending it (Slice 16) come next.

## 2. User problem or business need

- **User:** "I want to ask five bakers the same thing without writing five emails, and show them pictures of the cake I want."
- **Business:** this is the feature people pay for. The builder collects everything the AI needs to write a good email in Slice 15.
- **Free plan:** the prefilled email still saves free users time and gives them a gentle reason to upgrade, at no cost to the business.

## 3. Database tables involved and why they exist

### New tables
| Table | Why |
|---|---|
| `inquiries` | One inquiry: the event, the vendor category, `event_details` (JSON: type, date, city, venue, guest count, budget), `notes`, `questions` (up to 10), status (`draft`, `approved`, `sending`, `sent`), and the email text columns Slice 15 will fill. |
| `inquiry_vendors` | Who it goes to: one row per saved vendor, with a `reply_token` (122 random bits) for the Reply-To address in Slice 16, and the sending status. |
| `inquiry_attachments` | Photos and palettes: the storage path and `kind` (`photo` or `palette`). |

### Storage
- **Bucket `inquiry-attachments`:** private, 5 MB per file, JPG, PNG and WebP only.
- **Paths:** `{owner id}/{inquiry id}/{random}.jpg`, so the folder says whose file it is and which inquiry it belongs to.

### Functions
| Function | Purpose |
|---|---|
| `can_write_inquiries(event)` | Premium and an event the user can edit (`is_event_editable`, Slice 13b). |
| `is_inquiry_editable(inquiry)` | A draft the user can write. |
| `is_inquiry_owner(inquiry)` | The user's own inquiry, for reading. Reading needs no Premium, so drafts are kept if Premium ends. |
| `create_inquiry(event, saved vendors, details, questions)` | The only way to create an inquiry. Checks Premium, the event, 1–20 vendors saved to this event, still listed and with an email, all one category. |
| `can_upload_inquiry_file(name)` | Storage uploads: the user's folder, a draft they can write, fewer than 10 attachments. |
| `can_delete_inquiry_file(name)` | Storage deletes: the user's folder, and a draft they can write or an inquiry that's gone (cleaning up). |
| `inquiry_attachments_limit()` | Trigger: at most 10 attachments per inquiry, locking the inquiry row so two uploads can't both be the tenth. |
| `inquiry_questions_valid(questions)` | Each question 1–300 characters (used by a check constraint). |

## 4. API endpoints involved and their purpose

No API Routes. Server Actions (`app/(app)/app/events/[eventId]/inquiries/actions.ts`):

| Action | Purpose |
|---|---|
| `createInquiry` | Prefills the details from the event, its guests and its budget, adds the category's suggested questions, calls `create_inquiry`, and opens the builder. |
| `saveInquiryDraft` | Saves the form. Called by autosave, the Save button and the form itself without JavaScript. |
| `prepareAttachmentUpload` | Checks the photo, chooses the storage path, returns a one-time upload link. |
| `confirmAttachment` | Checks the file arrived in storage, then records it. If the database refuses (the 10-photo limit), deletes the file. |
| `removeAttachment` | Deletes the record and the file. |
| `deleteDraftInquiry` | Deletes every file in the inquiry's folder (including unconfirmed uploads), then the draft. |

Every action checks Premium and the read-only rule first, so the user gets a clear message, and the database checks again.

## 5. Files created or modified and why they are important

### Database
- `20261212180000_inquiries.sql`: the tables, bucket, functions, policies and trigger.

### Shared logic (`packages/core/src/inquiries.ts`)
- Limits matching the database (20 vendors, 10 questions, 300-character questions, 2,000-character notes, 10 photos of 5 MB).
- `suggestedQuestions(category)`: "Are you available on our date?" plus three per category.
- `prefillInquiryDetails`, `readInquiryDetails` (reads stored JSON defensively), `inquiryDraftSchema` (Zod; blank questions dropped), `draftToDetails`.
- `attachmentProblem`, `createInquiryMessage` (friendly errors), `INQUIRY_STEPS`.
- `vendorEmailHref(...)`: the prefilled email link.
- `midSentence` in `vendors.ts`: "bakers", "makeup artists", but "DJs".

### Web app
- `lib/inquiries.ts`: loading inquiries, one inquiry with signed thumbnail links, the vendors that can be contacted, and the prefilled details.
- Pages: `inquiries/page.tsx` (list), `inquiries/new/page.tsx` (choose vendors), `inquiries/[inquiryId]/page.tsx` (builder).
- Components in `components/inquiries/`: `StepIndicator`, `VendorMultiSelect`, `InquiryForm` (with the questions editor), `PhotoUploader` (with the arch-shaped thumbnail grid), `DeleteInquiryButton`.
- My vendors: a **Contact vendors** button (with a Premium badge for free users). `VendorTabs` gains **Inquiries**; the main navigation keeps **Vendors** highlighted there.
- Vendor profile: the prefilled email link, and a note pointing free users to Premium and Premium users to inquiries.
- `.github/workflows/ci.yml` (PR #42): CI starts Supabase storage.

### Tests
- `packages/core/src/inquiries.test.ts` (9), `vendors.test.ts` (1 new), `tests/integration/inquiries.int.test.ts` (8), `e2e/inquiries.spec.ts` (2).

## 6. Authentication flow step by step

**Starting an inquiry**
1. The action calls `requireUser()`, validates the ids, and checks Premium and the read-only rule.
2. It reads the event and the chosen vendors as the user (RLS: only their own).
3. `create_inquiry` runs with elevated rights but uses `auth.uid()` and checks everything again.

**Adding a photo**
1. The browser resizes the image and asks `prepareAttachmentUpload` for a link.
2. The server picks the path in the user's own folder. Creating the link already needs the storage insert policy, so the folder, draft and limit are checked.
3. The browser uploads straight to storage with the one-time link. The file never passes through the app's server.
4. `confirmAttachment` checks the path is the user's, the file exists, and records it (RLS and the trigger check again).

**Viewing photos:** thumbnails use signed links that expire after an hour. Another user can't open a file even with its exact path.

## 7. How the feature works from the user's perspective

1. **Jordan has Premium** and has saved two bakers and a florist.
2. **On My vendors, Contact vendors** opens a page with one box per category. She ticks both bakers and taps **Write to 2 bakers**.
3. **The builder** shows "Going to 2 vendors", then her event (Wedding, June 15, 2028, Toronto, 120 guests, the cake budget), notes, and four starter questions.
4. **She edits.** A moment after she stops typing, "All changes saved" appears.
5. **She adds a colour palette and a photo of a cake she likes.** They appear as arch-shaped swatches.
6. **She leaves and comes back** from the Inquiries tab: everything is as she left it.
7. **Taylor, on the free plan,** sees the Premium prompt. On a bakery's profile, tapping the email address opens her own email app with "Inquiry about our wedding on June 15, 2028" and a short message with the usual questions, ready to send.

## 8. How the feature works technically

- **One category per inquiry by design:** each category is its own form on the choose page, and `create_inquiry` refuses mixed categories.
- **Autosave without losing keystrokes:** the form fields are controlled by React state, and saving calls the server action directly with the form's data. A normal form submission would make React 19 reset the fields after saving, wiping anything typed meanwhile. Without JavaScript the same action still works as a plain form post.
- **Photos are made in the browser:** `createImageBitmap` (which respects the photo's rotation) and a canvas resize to at most 2,400 pixels, saved as JPEG at quality 0.85, then lower if still over 5 MB. Transparent PNGs get a white background.
- **Direct uploads with signed links:** the server never handles the file bytes, and the one-time link only works for the path the server chose.
- **Prefilled details:** the guest count is everyone not declined. The budget is the estimated total of the budget category matching the vendor type (bakers → Cake), formatted in the event's currency.
- **The email link** is built with `encodeURIComponent` rather than `URLSearchParams`, which would turn spaces into "+" in some mail apps.

## 9. Security considerations implemented

- **RLS on every table, and policies on storage.** Reading is the owner's; changes need Premium, an editable event and a draft.
- **No direct creation:** clients can't insert inquiries or inquiry vendors, so every vendor list passes `create_inquiry`'s checks.
- **Column-level grants:** clients can't change status, the email text or reply tokens.
- **Private storage:** a private bucket, the owner's folder enforced by policy, short-lived signed links, a 5 MB and images-only limit in storage itself.
- **Photo privacy:** re-saving in the browser removes hidden details such as GPS location before anything is sent to vendors.
- **Limits in the database:** 20 vendors, 10 questions, 10 photos (with a row lock), text lengths, details size.
- **Paths are never trusted from the browser:** the server chooses them and checks them again on confirm.

## 10. Tests added

**Unit tests: 10 new (core now 213)**
- Suggested questions for every category, prefilled details, reading stored details, the draft form's rules, file checks, labels and error messages.
- The prefilled email: the whole message, missing date, city or name, and no event.
- `midSentence` ("DJs" stays capitalised).

**Database integration tests (`inquiries.int.test.ts`, local Supabase): 8**
1. Premium is needed to start an inquiry.
2. One inquiry to three bakers, with three distinct reply tokens; mixed categories and no vendors are refused.
3. The owner edits the draft but can't change its status or add vendors directly.
4. Photos upload through a one-time link; another user can't open them; uploads to another folder or a made-up inquiry, non-images and files over 5 MB are refused.
5. At most 10 photos, in the table and in storage.
6. Other users can't see, change or delete anything.
7. After Premium ends: drafts are readable but frozen.
8. Deleting a draft removes its vendors and photos.

**Browser tests (`inquiries.spec.ts`), desktop and phone**
- Premium: profile link to inquiries, Contact vendors, choosing bakers, prefilled details and questions, autosave, a palette and a photo (the thumbnail really loads from storage), leaving and coming back, removing a photo, deleting the draft. Axe checks on each page.
- Free: the Premium prompt on both pages, and the prefilled email link with the Premium note. Axe check.

**Local checks**
- **PGlite:** all 16 migrations, then 64 checks, with stand-ins for Supabase storage.
- **Throwaway preview pages** (in a temporary copy, never committed): the builder and the vendor profile on desktop and phone. No accessibility violations, no sideways scrolling, no console errors; choosing vendors, adding and removing questions, and the decoded email link checked.
- Lint, type check, unit tests and a production build.

## 11. Bugs encountered

1. **A text replacement damaged the migration:** inserting a SQL function with JavaScript's `String.replace` turned `$$` into `$` and `$'` into "the rest of the file", producing broken SQL.
2. **A PGlite check expected an empty list** where signed-out visitors actually get "permission denied", which is stricter.
3. **A browser test locator matched two elements:** "Question 1" also matched the "Remove question 1" button.
4. **"DJs" became "djs"** when category names were lowercased mid-sentence.
5. **Core's tests can't use `URL`:** the shared package has no browser or Node types.
6. **CI didn't run Supabase storage,** so 3 photo tests failed with "name resolution failed" (503) and the browser tests never ran.
7. **PRs merged before CI finished,** again (#41, #42, #43 and #44).
8. **The second test photo was labelled a palette:** the test set a file directly on the hidden file input after clicking "Add a colour palette", so the uploader still had the palette type. Real users always choose with a button, which sets the type.
9. **A flaky wait:** the free-plan test checked "My vendors (3)" before the third save finished. It passed on retry.
10. **Still flaky after the first fix:** the heart shows as saved straight away (an optimistic update), before the server has saved anything. Waiting for the heart and moving to the next page could cancel a save still in progress.

## 12. How the bugs were fixed

1. Rewrote the damaged lines and used a replacer function (`() => text`), which inserts text literally. PGlite then applied every migration.
2. The check now expects the refusal.
3. Locate text boxes by role and exact name (`getByRole("textbox", { name: "Question 1", exact: true })`).
4. `midSentence` lowercases only a capital followed by a lowercase letter.
5. The test splits the link by hand with `decodeURIComponent`.
6. PR #42 removed `storage-api` from the services CI skips. Image transformation is off, so `imgproxy` stays skipped.
7. **No code change.** Branch protection on `main` would stop merges before CI passes.
8. The test now clicks **Add photos** and uses the file chooser, as a user would.
9. The test waits for the heart to show as saved, then reloads before checking the count.
10. The reliable signal is the screen-reader announcement "… was saved to My vendors.", which appears only after the server confirms (the Slice 8 test already waits for it). The test now waits for that announcement after each save (PR #44). CI then passed 64 of 64 with no retries.

## 13. Key technical decisions and why they were chosen

- **Create only through a database function:** checking several vendors, one category and the vendor list together is easiest and safest in one transaction.
- **A server-chosen path and one-time upload links:** files go straight to storage and the server never trusts a path from the browser.
- **Resize in the browser instead of a HEIC converter library:** phones usually hand the browser a JPEG, Safari reads HEIC, it keeps large phone photos under 5 MB, and it strips location data. A HEIC file from Chrome on a computer gets a clear message.
- **20 vendors per inquiry:** Slice 16 plans a daily limit of 25 vendor emails.
- **Removing a saved vendor removes it from drafts** (`on delete cascade`). Slice 16 will revisit this for vendors already contacted.
- **Drafts are kept but frozen when Premium ends,** like read-only events in Slice 13b.
- **Columns for Slices 15 and 16 created now:** one table design, no second migration for the same table.
- **The default email app, not Gmail:** the founder's choice; people use different email apps.

## 14. What I learned from this slice

- **`String.replace` treats `$` specially** in its replacement text. When the text is code, pass a function.
- **CI only tests what it starts:** a new kind of service (storage) needs the CI setup checked too.
- **React 19 resets forms after a form action,** which matters for autosave.
- **Signed upload links** keep files away from the app server while the database still decides who may upload.
- **Re-encoding images is also a privacy feature.**
- **Locators should be exact** when labels contain each other.
- **An optimistic UI isn't proof of a save:** tests should wait for the server's confirmation, not the instant visual change.

## 15. Resume talking points

- Built a multi-vendor inquiry builder for a Next.js and Supabase SaaS: vendor selection by category, autosaving drafts, and private photo uploads with browser-side resizing, signed upload links and database-enforced limits.
- Enforced the rules in PostgreSQL (Row Level Security, column grants, a transactional creation function, storage policies, a locking trigger) and covered them with 64 PGlite checks, 8 integration tests against real storage, and end-to-end tests on desktop and mobile.
- Added a free-plan path that opens the user's own email app with a ready-written message, at no sending cost.

## 16. Interview talking points

**"How do photo uploads work?"**
The browser resizes the photo and asks the server for a one-time upload link. The server chooses the path in the user's own folder, and creating the link already goes through the storage policy. The browser uploads straight to storage, then the server checks the file is there and records it. Thumbnails use links that expire after an hour.

**"How do you stop someone mixing categories or contacting another user's vendors?"**
Clients can't insert inquiries at all. The only way in is `create_inquiry`, which checks Premium, the event, that every vendor is saved to that event and still listed with an email, and that they're all one category, in one transaction.

**"Tell me about a bug."**
I inserted a SQL function into a migration with JavaScript's `replace`, and it silently turned `$$` into `$` and `$'` into the rest of the file. The PGlite harness caught it before anything reached a database. Now I pass a function as the replacement.

**"Tell me about a CI problem."**
CI's local Supabase skipped the storage service to start faster. The first slice that stored files failed in CI only. The fix was one line, but it showed that a new kind of service needs its CI setup checked too.

**"What would you improve?"**
- Branch protection on `main`.
- Let users add or remove vendors on an existing draft.
- Questions in boxes that wrap on phones (long questions are cut off until tapped).
- A small view for drafts after Premium ends, showing the details rather than just the prompt.
