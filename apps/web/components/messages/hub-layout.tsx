import Link from "next/link";
import { hubHref, type HubFilters as Filters, type VendorCategory } from "@kims-planner/core";
import type { ConversationSummary, ConversationThread } from "@/lib/messages";
import type { SavedVendor } from "@/lib/saved-vendors";
import { cn } from "@/lib/utils";
import { ConversationList } from "./conversation-list";
import { HubFilters } from "./hub-filters";
import { ThreadView, type ReplyAccess } from "./thread-view";

/**
 * Two panes side by side on wide screens. On smaller screens one at a time:
 * the list, then the open conversation with a link back.
 */
export function HubLayout({
  eventId,
  filters,
  conversations,
  total,
  categories,
  clearHref,
  thread,
  savedVendor,
  access,
}: {
  eventId: string;
  filters: Filters;
  /** Conversations matching the filters. */
  conversations: ConversationSummary[];
  /** How many there are without the filters. */
  total: number;
  categories: VendorCategory[];
  /** Link that removes the filters, or null when none are on. */
  clearHref: string | null;
  thread: ConversationThread | null;
  /** The conversation's vendor in My vendors, if it's still there. */
  savedVendor: SavedVendor | null;
  access: ReplyAccess;
}) {
  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
      <section aria-label="Conversation list" className={cn("min-w-0 flex-col gap-4", thread ? "hidden lg:flex" : "flex")}>
        <HubFilters eventId={eventId} filters={filters} categories={categories} />
        <p className="text-sm text-plum" data-testid="conversation-count">
          {clearHref ? (
            <>
              Showing {conversations.length} of {total}.{" "}
              <Link href={clearHref} className="font-medium underline underline-offset-4">
                Clear filters
              </Link>
            </>
          ) : (
            `${total} ${total === 1 ? "conversation" : "conversations"}`
          )}
        </p>
        {conversations.length > 0 ? (
          <ConversationList conversations={conversations} eventId={eventId} filters={filters} currentId={thread?.id ?? null} />
        ) : (
          <p className="rounded-lg border border-rosy/40 bg-white p-6 text-plum shadow-sm">No conversations match these filters.</p>
        )}
      </section>

      {thread ? (
        <div className="flex min-w-0 flex-col gap-4">
          <Link href={hubHref(eventId, filters)} className="inline-flex min-h-11 items-center self-start text-sm font-medium text-plum underline underline-offset-4 lg:hidden">
            <span aria-hidden="true">←&nbsp;</span>Back to all messages
          </Link>
          <ThreadView key={thread.id} thread={thread} savedVendor={savedVendor} eventId={eventId} access={access} />
        </div>
      ) : (
        <div className="hidden rounded-lg border border-rosy/40 bg-white p-10 text-center shadow-sm lg:block">
          <p className="text-plum">Choose a conversation to read it here.</p>
        </div>
      )}
    </div>
  );
}
