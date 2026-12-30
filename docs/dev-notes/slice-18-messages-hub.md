# Slices 18 and 18c: Messages hub, and deleting conversations and inquiries (development notes)

**PRD requirement:**
- **HUB-3:** one place to read every vendor conversation in an event, with the full history per vendor.

**Founder decision (Dec 29, 2026):**
- **Deleting (Slice 18c):** the founder asked to be able to delete inquiries and messages. No later slice covered it (only drafts could be deleted, and Slice 26 deletes whole accounts), so it was added to the plan as Slice 18c. It deletes a whole conversation, not single messages.

**Shipped in two PRs:**
- **[PR #57](https://github.com/kimberly-bonilla/kims-planner/pull/57)** (`7a0f5f1`, merged as `0218c1f`): the hub.
- **[PR #58](https://github.com/kimberly-bonilla/kims-planner/pull/58)** (`0fcd56d`, merged as `c95119a`): deleting.
- CI passed on both PRs and then on `main` for both (**68 of 68** browser tests each time). Vercel deployed them.

**Live:** https://www.kimsplanner.com. Both migrations were applied to the live database before their code was merged, each after a dry run:
- `20261229120000_hub.sql`. Checked:
  - `conversation_summaries` uses the reader's own Row Level Security; signed-out visitors can't read it.
  - Signed-in users can call `mark_conversation_read` but can't write `last_read_at` directly; signed-out visitors can do neither.
  - `record_vendor_reply` is still callable only by the server. All 8 messages were still there.
- `20261230120000_delete_inquiries.sql`. Checked:
  - Signed-in users can call `delete_conversation` and `delete_inquiry`; signed-out visitors can't. Nobody can delete from `messages` directly.
  - The number of inquiries (9) and messages (12) was the same before and after.

**On the live site:** three new vendor replies arrived after the hub migration, each with a notification. After both merges, 4 conversations had been opened and none were unread.

---

## 1. Problem it solves

Slice 17 brought replies into the app, but Messages was one long page of folded conversations, with nothing to show which replies were new. Sent inquiries couldn't be removed.

**Slice 18:**
- **One list:** every conversation from every inquiry in the event, newest activity first, with the vendor's status and a preview of the last message.
- **Side by side:** on a computer, the open conversation shows beside the list. On a phone, one at a time, with a link back.
- **Unread:** each conversation shows how many replies are new. Opening it clears that, and its notifications.
- **Filters:** by category and by vendor status.
- **Vendor details:** status, email, phone, website, and links to the inquiry and the profile.
- **Notifications go to the right place:** they open that vendor's conversation.

**Slice 18c:**
- **Delete a conversation,** or **an inquiry at any stage,** after confirming.

## 2. User problem or business need

- **User:** "I've written to bakers, florists and photographers. Who has answered, what's new, and how do I call them?" And: "I sent a test inquiry. How do I get rid of it?"
- **Business:** the hub is where Premium users follow up with vendors, and the next slices build on it: replying from the app (18b), comparing vendors (19) and confirming one (20).

## 3. Database tables involved and why they exist

No new tables.

### New column
| Column | Why |
|---|---|
| `inquiry_vendors.last_read_at` | When the user last read this conversation. Replies saved after it are unread. |

### New view
| View | Why |
|---|---|
| `conversation_summaries` | One row per conversation: vendor, category, status, last message and unread count. The list doesn't have to load every message. `security_invoker = true`, so the reader's own Row Level Security applies to every table underneath. |

### Functions
| Function | Purpose |
|---|---|
| `mark_conversation_read(conversation, up_to)` | Marks the owner's conversation read up to the newest message they were shown, and its reply notifications too. Never moves back, and never past now. |
| `record_vendor_reply(…)` | Same as Slice 17, except the notification links to `/hub?conversation={id}`. |
| `delete_conversation(conversation)` | Deletes its messages, file records and notifications. Keeps the vendor on the inquiry with its reply address. Returns the files to remove from storage. |
| `delete_inquiry(inquiry)` | Deletes an inquiry at any stage, with its vendors, conversations and notifications. Refused while emails are going out. Returns the files to remove. |
| `is_inquiry_sending(inquiry)` | Internal: true while an email is going out. A send stuck for 10 minutes no longer counts, the same rule as retrying. |

## 4. API endpoints involved and their purpose

No new API Routes. Three Server Actions:

| Action | Purpose |
|---|---|
| `markConversationRead(conversationId, upTo)` | Called by the browser once a conversation is on screen. Refreshes the list and the bell. |
| `deleteConversation(eventId, conversationId)` | Deletes it, removes its files, and goes back to Messages. |
| `deleteInquiry(eventId, inquiryId)` | Replaces `deleteDraftInquiry`: any stage. Removes photos and vendors' files, and goes back to Inquiries. |

**Pages:**
- `/app/events/[eventId]/hub`: the list. Redirects `?conversation={id}` to that conversation.
- `/app/events/[eventId]/hub/[inquiryVendorId]`: one conversation (beside the list on wide screens).
- Both accept `?category=` and `?status=`.

## 5. Files created or modified and why they are important

### Database
- `20261229120000_hub.sql`: the column, the view, `mark_conversation_read`, and the new notification link.
- `20261230120000_delete_inquiries.sql`: the two delete functions.

### Shared logic (`packages/core/src/hub.ts`)
- `parseHubFilters`, `hubHref`, `hasHubFilters`, `filterConversations`, `messagePreview`.

### Web app
- `lib/messages.ts`: `getConversationSummaries` (the list) and `getConversationThread` (one conversation, with file links only for that one).
- `lib/message-files.ts`: removes vendors' files from storage after a delete.
- `app/(app)/app/events/[eventId]/hub/`: the two pages and their actions.
- `components/messages/`:
  - `hub-page-view.tsx`: what both pages share, including the upgrade prompt and empty state.
  - `hub-layout.tsx`: one or two panes.
  - `conversation-list.tsx`, `hub-filters.tsx`, `thread-view.tsx`, `vendor-header.tsx`.
  - `mark-read.tsx`: marks the conversation read from the browser.
  - `local-time.tsx`: times in the reader's own time zone.
  - `delete-conversation-button.tsx`.
- `components/inquiries/delete-inquiry-button.tsx`: "Delete draft" or "Delete inquiry", with different warnings.
- `lib/vendor-replies.ts`: the reply email links straight to the conversation.

### Tests
- `packages/core/src/hub.test.ts` (5).
- `tests/integration/vendor-replies.int.test.ts` (2 more).
- `e2e/inquiries.spec.ts`: the sending test continues through the hub and deleting.

## 6. Authentication flow step by step

1. **Signed in:** the pages and actions need a signed-in user; otherwise they go to the login page.
2. **Their event:** `getEventOr404` shows "not found" for an event that isn't theirs.
3. **Premium:** without it, the pages show the upgrade prompt and don't load any conversation. Nothing is deleted.
4. **Reading:** the view and the messages are read as the user, so Row Level Security returns only their own rows. A conversation from another event, or someone else's, is "not found".
5. **Marking read:** the function checks that the caller owns the event.
6. **Deleting:** the function checks owner, Premium and an editable event, the same rule as every other inquiry change.
7. **Files:** users can't write to the vendors' files bucket. After the database has checked and deleted, the server removes exactly the files the function returned.

## 7. How the feature works from the user's perspective

1. **Jordan clicks the notification** "Sweet Layers Bakery replied to your inquiry". The conversation opens.
2. **At the top:** Sweet Layers Bakery, **Replied**, with its email, phone and website.
3. **Below:** Jordan's email, then Maria's reply with its menu to download.
4. **Beside it (computer)** or behind **Back to all messages** (phone): every other conversation. New ones say "1 unread".
5. **Filters:** choosing Replied and pressing **Apply filters** shows "Showing 1 of 2", with **Clear filters**.
6. **Delete conversation** asks first. The inquiry stays, and if the vendor writes again the conversation comes back.
7. **Delete inquiry,** on the inquiry's page, also asks first. It warns that sent emails can't be taken back, and that later replies won't arrive.

## 8. How the feature works technically

- **Unread is calculated, not stored:** inbound messages saved after `last_read_at`. It uses when the app saved the reply, not the email's own date, so a reply delivered late still shows as unread.
- **Read up to what was shown:** the browser sends the time of the newest message on the page, so a reply that arrives while someone is reading stays unread.
- **Marked from the browser, not while rendering:** Next.js can load linked pages early. Marking read during rendering could clear conversations nobody opened.
- **Filters live in the address:** they survive a refresh and going back, and work without JavaScript. They apply on the button, never on change (WCAG 3.2.2).
- **Notification links use `?conversation=`:** the migration goes live before the code. The old Messages page ignores the extra part, while `/hub/{id}` would have been "not found" until the deploy.
- **Deleting a conversation keeps the reply address:** the vendor stays on the inquiry, so a later reply still matches.
- **Deleting locks the inquiry first,** so it can't run in the middle of recording a send.
- **Limits aren't given back:** they're counted in `send_usage`, not from the messages.

## 9. Security considerations implemented

- **The view can't leak:** `security_invoker` applies the reader's own rules. Without it, a view can bypass Row Level Security.
- **Narrow writes:** users can't update `last_read_at` or delete messages directly, only through functions that check ownership.
- **No false "read":** a time in the future is capped at now, so it can't hide later replies.
- **Sending limits can't be reset** by deleting inquiries.
- **Safe links:** a vendor's website is shown only if it's http or https, and opens without access to the app's page.
- **Deleting takes two steps,** and focus starts on Cancel, so pressing Enter doesn't delete by accident.
- **Files:** the server removes only the paths the database returned, never paths sent by the browser.

## 10. Tests added

**Unit tests: 5 new in core (238 in all; 29 in the web app)**
- Filters from the address (unknown values mean "all"), links that keep filters, filtering, previews (emoji not cut in half).

**PGlite checks: 19 for the hub, 18 for deleting (the hub migration was also checked against the Slice 14–17 checks)**
- Hub: unread counts, newest first, marking read up to a message, never moving back, late deliveries, removed and unlisted vendors, ended Premium keeps everything, other users and visitors refused.
- Deleting: other users, visitors and ended Premium refused; only the right messages and notifications go; a later reply brings a conversation back; refused while sending; limits not given back; saved vendors stay.

**Database integration tests (local Supabase): 2 new**
1. The hub counts unread replies until the owner reads them.
2. Owners delete a conversation, a new reply restarts it, then they delete the inquiry; another user can't do either.

**Browser test (desktop and phone)** continues the sending test:
- The reply is first in the list, "1 unread" and Replied; filtering and clearing; the notification opens the conversation; the unread mark clears.
- Without Premium: the upgrade prompt, with both messages still in the database.
- Deleting a conversation leaves the other; deleting the inquiry empties Messages and removes the vendor's file from storage.
- Accessibility checks on the list, the conversation and the delete dialog.

**Local checks:** throwaway previews (never committed) with sample conversations, long names and long addresses, on desktop and phone.

## 11. Bugs and problems encountered

1. **A long web address in a reply ran off the phone screen.** Found in the preview, before release.
2. **The preview's check missed it:** it reported no sideways scrolling.
3. **The first check of an open conversation tested the wrong page:** marking it read needs a sign-in, so the preview had moved to the login page.
4. **A database check failed once, then passed 12 times in a row.**
5. **The live database was paused:** the migration's dry run timed out, and Supabase listed the project as `INACTIVE`. Logins and vendor replies couldn't work during that time.

## 12. How they were fixed

1. Messages are now never wider than the screen (`max-w-full`), so long addresses wrap.
2. The check compared the page's width with the window's, but the phone's window had grown with the page. It now compares with the screen's width. The screenshot is what showed the problem.
3. The preview blocks that one request, and the check now also reports which page it's on and whether the conversation is there.
4. The local test database's clock only counts whole milliseconds, so two steps can get the same time. That is the likely cause; the failing check itself wasn't captured. The live database records microseconds.
5. The founder restored the project in Supabase. All accounts, events, messages and files were still there. Free projects are paused after a quiet period, so this can happen again (see section 16).

## 13. Key technical decisions and why they were chosen

- **A view for the list:** one query with the last message and unread count per conversation, instead of loading every message and signing every file link.
- **One "last read" time per conversation,** not a read mark on every message: simpler, and enough with one reader per event.
- **A function to mark read,** not a direct update: it also handles the notifications, and never moves back.
- **Server-rendered panes:** each conversation has its own address, so links, the back button and refreshing all work.
- **Hide, don't delete, without Premium:** everything is back when Premium is.
- **Two kinds of delete:** a conversation can come back with a new reply; an inquiry can't, so its dialog says so.
- **Really deleted, not hidden:** when someone deletes messages, they should be gone, including the files.
- **Slice 18c on its own branch,** so it didn't hold up the hub.

## 14. What I learned from this slice

- **Look at the screenshot, not only the numbers:** two automated checks reported success while the page was wrong or wasn't even the right page.
- **Order of release affects design:** when the database changes first, new data has to work with the old code too.
- **Rendering a page isn't the same as someone reading it.**
- **Check what depends on a record before allowing its deletion:** limits, reply addresses, files and notifications all needed a decision.
- **A failure that goes away still deserves a look.**
- **Free hosting has limits that look like outages.**

## 15. Resume talking points

- Built a two-pane messaging hub in Next.js and Supabase with unread tracking, URL-based filters and a responsive single-pane mobile layout, checked for WCAG 2.2 AA issues with automated tests on desktop and phone.
- Designed a `security_invoker` PostgreSQL view and ownership-checked functions so conversation lists, read state and deletion all respect Row Level Security.
- Added safe deletion across related messages, private files and notifications, without resetting sending limits or breaking the matching of later replies.

## 16. Interview talking points

**"How do you track unread messages?"**
Each conversation has one "last read" time, and unread means replies saved after it. The browser sends the time of the newest message it showed, so a reply that arrives while someone is reading stays unread. I compare with when we saved the reply, because an email's own date can be older than the last visit.

**"Why not mark it read when the page renders?"**
Frameworks can load linked pages early. Rendering a page doesn't prove anyone looked at it, so the browser marks it once it's on screen.

**"How do you deploy a database change without breaking the live site?"**
The database goes first, so it has to work with the code already running. Notifications here link to `/hub?conversation=…`: the old page ignores the extra part, and the new one redirects to the conversation.

**"What did you consider when adding delete?"**
What else depends on the record. Limits are counted separately, so deleting can't reset them. Files are removed after the database has checked and deleted the rows. Deleting a conversation keeps the vendor's reply address, so a later answer isn't lost; deleting the inquiry does lose it, and the dialog says so.

**"Tell me about a bug."**
A long link in a reply ran off the side of the phone. My automated check said there was no sideways scrolling, but the screenshot showed it. The check compared the page with the window, and the window had grown with the page. I fixed both the layout and the check.

**"What would you improve?"**
- Replying from the hub (Slice 18b).
- An unread count on the Messages tab.
- New replies appearing without a refresh.
- Loading long lists in pages.
- A paid Supabase plan before real customers, so the database isn't paused, plus an alert when the site can't reach it.
- Branch protection on `main`.
