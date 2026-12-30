import Link from "next/link";
import { hubHref, messagePreview, vendorCategoryLabel, type HubFilters } from "@kims-planner/core";
import { StatusBadge } from "@/components/vendors/vendor-status";
import type { ConversationSummary } from "@/lib/messages";
import { cn } from "@/lib/utils";
import { LocalTime } from "./local-time";

/** Every vendor conversation, newest activity first, with unread replies marked. */
export function ConversationList({
  conversations,
  eventId,
  filters,
  currentId,
}: {
  conversations: ConversationSummary[];
  eventId: string;
  filters: HubFilters;
  currentId: string | null;
}) {
  return (
    <ul className="flex flex-col gap-2 lg:max-h-[70vh] lg:overflow-y-auto lg:p-1" aria-label="Conversations">
      {conversations.map((c) => {
        const unread = c.unreadCount > 0;
        return (
          <li key={c.id}>
            <Link
              href={hubHref(eventId, filters, c.id)}
              aria-current={c.id === currentId ? "page" : undefined}
              className={cn(
                "flex flex-col gap-1.5 rounded-lg border bg-white p-4 text-plum shadow-sm hover:bg-ivory",
                c.id === currentId ? "border-2 border-plum" : "border-rosy/40",
              )}
            >
              <span className="flex items-start justify-between gap-3">
                <span className={cn("min-w-0 break-words", unread ? "font-semibold" : "font-medium")}>{c.vendorName}</span>
                {unread && (
                  <span className="shrink-0 rounded-full bg-plum px-2.5 py-0.5 text-xs font-medium text-white tabular-nums">
                    {c.unreadCount} unread
                  </span>
                )}
              </span>
              <span className={cn("truncate text-sm", unread && "font-medium")}>{c.lastSubject}</span>
              <span className="truncate text-sm">
                {c.lastDelivery === "failed" ? <span className="font-medium">Not sent: </span> : c.lastDirection === "outbound" && "You: "}
                {messagePreview(c.lastPreview)}
              </span>
              <span className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span>
                  {vendorCategoryLabel(c.category, "singular")} · <LocalTime iso={c.lastAt} />
                </span>
                {c.status && <StatusBadge status={c.status} />}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
