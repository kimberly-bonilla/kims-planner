# Slice 19: Vendor comparison (development notes)

**Goal (from the plan, CMP-1):** the user compares replying vendors side by side on price, availability, services, history and notes, typing the values in themselves.

**Decisions made while building (Dec 30, 2026):**
- **Who is compared:** vendors who replied, vendors marked Replied or Confirmed by hand (they may have phoned), and any vendor the user wrote notes about. Contacted vendors who haven't replied are only counted.
- **Without Premium,** existing notes can be read but not changed, the same rule as conversations in Slice 18b.

**Shipped in one PR:** [PR #62](https://github.com/kimberly-bonilla/kims-planner/pull/62) (`42f98b9`, merged as `7595cc6`). CI passed on the PR and then on `main` (**68 of 68** browser tests each time). Vercel deployed it.

**Live:** https://www.kimsplanner.com. The migration was applied to the live database before the code was merged, after a dry run:
- `20270101120000_comparison_notes.sql`. Checked:
  - All 12 messages, 8 inquiries, 5 conversations and 6 saved vendors were still there, and the new counts added up to 12 messages.
  - Signed-in users can read and save notes; signed-out visitors can't. Nobody can move notes to another vendor or delete them directly.

**On the live site:** when the slice was checked after the merge, one vendor already had a price and availability saved.

---

## 1. Problem it solves

After a few vendors reply, the answers are spread over several email threads. Deciding means opening each one again.

- **Compare page:** one category at a time, one column per vendor.
- **Four fields per vendor:** price, availability, services and notes.
- **History:** how many messages, when they last replied, and a link to the conversation.
- **Comparison notes in the conversation:** the same fields, to fill in while reading.

## 2. User problem or business need

- **User:** "Three bakers answered. Who's free, who's cheapest, and what do I get for it?"
- **Business:** comparing is the step between getting replies and booking (Slice 20). Without it, people would copy the answers into a spreadsheet and leave the app.

## 3. Database tables involved and why they exist

### New table: `comparison_notes`
| Column | Why |
|---|---|
| `saved_vendor_id` | Primary key, so each saved vendor has at most one set of notes. Notes are deleted with the saved vendor. |
| `price`, `availability`, `services`, `notes` | Free text with length limits. Price is text so "from $450 + delivery" works. |
| `updated_at` | When it last changed. |

**Row Level Security**
| Action | Who |
|---|---|
| Read | The event's owner |
| Add, change | The event's owner, with Premium and an event they can edit |
| Delete | Nobody directly |

### New function
`save_comparison_notes(saved vendor, price, availability, services, notes)` saves only the fields it's given. It runs with the user's own rights, so the policies above decide.

### Changed view
`conversation_summaries` gains `message_count` (not counting replies that failed) and `last_reply_at`.

## 4. API endpoints involved and their purpose

No API Routes. One Server Action:

| Action | Purpose |
|---|---|
| `upsertComparisonNotes(event, saved vendor, changes)` | Checks the text, Premium and that the event can be edited, then saves the changed field. |

## 5. Files created or modified and why they are important

### Database
- `20270101120000_comparison_notes.sql`: the table, policies, function and view.

### Shared logic (`packages/core/src/comparison.ts`)
- `COMPARISON_FIELDS`: the four fields, with labels and limits, in one place.
- `comparisonChangesSchema`: checks what's being saved.
- `buildComparison`: decides who is compared and adds up their history.
- `pickComparisonGroup`, `compareHref`: which category to show, and its link.

### Web app
- `app/(app)/app/events/[eventId]/compare/page.tsx` and `actions.ts`: the page and saving.
- `lib/comparison.ts`: loads vendors, conversations and notes together.
- `components/compare/comparison-table.tsx`: columns or cards.
- `components/compare/comparison-cell.tsx`: one field that saves itself.
- `components/compare/comparison-panel.tsx`: the same fields in a conversation.
- `components/compare/compare-page-view.tsx`: categories, empty states and the upgrade prompt.
- `components/vendors/vendor-tabs.tsx`: the new Compare tab.
- `lib/messages.ts`: the history, and a conversation's notes.
- The two "remove vendor" messages now say comparison notes are lost too.

### Tests
- `packages/core/src/comparison.test.ts` (8), one more integration test, and a longer browser test.

## 6. Authentication flow step by step

1. **Signed out:** the page sends visitors to log in.
2. **Their event:** the page shows "not found" for anyone else's event.
3. **Reading:** the database only returns notes for vendors saved to the user's own events.
4. **Saving:** the action calls `requireUser`, then checks Premium and the event for a clear message.
5. **The database checks again:** the policy looks up the saved vendor's event, its owner, Premium, and whether the event can be edited. Calling the database directly doesn't get around it.

## 7. How the feature works from the user's perspective

1. **Jordan opens Maria's reply** in Messages and opens **Comparison notes**.
2. **Jordan types "$450 with delivery"** under Price. A moment later it says **Saved**.
3. **Compare bakers** opens the Compare page. The bakers who replied are next to each other.
4. **Jordan fills in the rest** there, and sees "4 messages · Last reply Jan 2".
5. **A line below** says one contacted vendor hasn't replied yet.
6. **On a phone,** each vendor is a card.

## 8. How the feature works technically

- **One piece of markup for both layouts:** each vendor is a list item. On wide screens the list is a CSS grid, and each vendor uses `subgrid`, so Price lines up with Price across all columns. On phones the same items stack.
- **Autosave:** a field saves one second after typing stops, or when the user leaves it.
- **One save at a time per field:** anything typed during a save is saved straight after, so an older value can't overwrite a newer one.
- **Only the changed field is sent.** `null` means "leave as it is" and an empty text means "clear it".
- **Failure:** the text stays, with **Try again**. Closing the tab with unsaved text shows the browser's warning.
- **Both places stay in step:** saving refreshes the Compare page and the conversations.
- **Several inquiries to one vendor** are added together, with a link to the latest conversation.

## 9. Security considerations implemented

- **Ownership comes from the saved vendor,** never from an event id sent by the browser.
- **Premium is enforced by the database,** not only by the page.
- **Column permissions:** users can't change which vendor the notes belong to.
- **Length limits** in both the app and the database.
- **The view uses the reader's own rights** (`security_invoker`), so the new counts can't reveal other people's conversations.
- **Notes are shown as plain text,** so nothing typed there can run as code.

## 10. Tests added

**Unit tests: 8 new in core (254 in all; 29 in the web app)**
- Which fields can be saved, and their limits.
- Who is compared, in what order, and who is counted as waiting.
- Adding up several conversations; hidden and removed vendors; which category opens.

**PGlite checks: 22 (the checks for earlier slices still pass)**
- Fields save separately and can be cleared.
- Another user, another Premium user and visitors are refused, for new and existing notes.
- Text that's too long, a missing vendor, moving notes and deleting them are refused.
- History before and after a reply; a failed reply isn't counted; a vendor's reply fills in nothing.
- After Premium ends, notes can be read but not changed. Removing the vendor removes them.

**Database integration test (local Supabase): 1 new**
- Two fields saved at the same moment are both kept, and the pages' own queries work.

**Browser test (desktop and phone)** continues the long inquiry test:
- A price typed in the conversation shows on Compare; availability typed there shows in the conversation.
- The message count, the "hasn't replied yet" line, no sideways scrolling, accessibility.
- Without Premium: notes readable, no fields to edit.

**Local checks:** a throwaway preview (never committed) at four sizes, including 375px: autosave, a failed save, six vendors, one vendor, nothing to compare, without Premium.

## 11. Bugs and problems encountered

No bugs were found after the code was written: CI passed on the first run. These are the problems that shaped the design:

1. **Two tabs could overwrite each other.** The conversation and the Compare page edit the same row. Saving the whole row from one would undo what the other had just saved.
2. **A table and cards normally mean two copies of every field:** a table has rows of fields, a phone needs one card per vendor.
3. **Five tabs don't fit in one row** on tablets, beside the side menu.

## 12. How they were fixed

1. Each field is saved on its own, in one database statement that leaves the others alone.
2. `subgrid` lines up the rows across vendors, so one copy of the markup works for both.
3. The tabs use two or three per row until there's room for all five.

## 13. Key technical decisions and why they were chosen

- **Free text, not numbers, for price:** vendors quote in many ways ("from", "per guest", "plus tax"). The agreed price goes in the budget, as a number.
- **Nothing is filled in from emails:** a wrong price copied by a computer is worse than an empty field. This is also what the plan asks.
- **A separate table, not more columns on `saved_vendors`:** saved vendors are free and notes are Premium, so they need different rules.
- **A function that runs with the user's rights:** the security rules stay in one place, the policies.
- **A list of vendors instead of an HTML table:** screen readers read one vendor at a time, and every field's label includes the vendor's name.
- **Fields instead of click-to-edit:** nothing to discover, and it works with a keyboard.

## 14. What I learned from this slice

- **Send only what changed.** It removes a whole kind of "my edit disappeared" bug.
- **`subgrid` lets one layout be a table and cards,** without JavaScript.
- **Autosave needs a plan for typing during a save,** and for failure.
- **"No value" and "empty value" are different:** one means leave it, the other means clear it.
- **Test the smallest screen on purpose.** 375px was a requirement, so it was one of the sizes checked.

## 15. Resume talking points

- Built a responsive vendor comparison view in Next.js and TypeScript using CSS subgrid, showing columns on desktop and cards on mobile from a single accessible markup.
- Implemented field-level autosave with queued saves, error recovery and a PostgreSQL upsert that changes only the edited field, so two open tabs don't overwrite each other.
- Enforced ownership and paid-plan access with Row Level Security and column permissions, tested at unit, database and browser level.

## 16. Interview talking points

**"How does your autosave work?"**
It saves one second after typing stops, or when the user leaves the field. Only one save runs at a time per field. If the user types during a save, the new text is saved right after, so saves can't arrive in the wrong order. If one fails, the text stays with a Try again button.

**"What if the same data is open in two tabs?"**
Each save sends one field, and the database leaves the others alone, so different fields never clash. If both tabs edit the same field, the last save wins. For one person's own notes that's acceptable; for shared editing I'd check a version number and show a conflict.

**"How did you make a comparison table work on a phone?"**
A normal table is organised by row, but a phone needs one card per vendor. I organised the markup by vendor and used CSS subgrid to line the rows up on wide screens. Every field exists once, so there's no hidden copy to keep in step.

**"Where do you check permissions?"**
In the database. The policy goes from the notes to the saved vendor to the event, and checks the owner and Premium. The page and the server action check too, but only to give a clear message.

**"What would you improve?"**
- Sorting vendors, for example by price, which would need a number beside the text.
- Printing the comparison or sharing it with a partner.
- Updating a second open tab without a refresh.
