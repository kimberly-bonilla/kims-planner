import { z } from "zod";
import { VENDOR_STATUSES, type VendorStatus } from "./saved-vendors";
import { VENDOR_CATEGORIES, type VendorCategory } from "./vendors";

/** HUB-3: which conversations the Messages list shows. */
export type HubFilters = { category: VendorCategory | null; status: VendorStatus | null };

type SearchParams = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

const hubFiltersSchema = z.object({
  category: z
    .enum(VENDOR_CATEGORIES.map((c) => c.value) as [VendorCategory, ...VendorCategory[]])
    .nullable()
    .catch(null),
  status: z.enum(VENDOR_STATUSES).nullable().catch(null),
});

/** Reads ?category=&status=. Never throws: anything unknown means "all". */
export function parseHubFilters(params: SearchParams): HubFilters {
  return hubFiltersSchema.parse({ category: first(params.category) ?? null, status: first(params.status) ?? null });
}

/** Link to the list, or to one conversation, keeping the filters. */
export function hubHref(eventId: string, filters: HubFilters, conversationId?: string): string {
  const query = [filters.category && `category=${filters.category}`, filters.status && `status=${filters.status}`]
    .filter(Boolean)
    .join("&");
  return `/app/events/${eventId}/hub${conversationId ? `/${conversationId}` : ""}${query ? `?${query}` : ""}`;
}

export function hasHubFilters(filters: HubFilters): boolean {
  return Boolean(filters.category || filters.status);
}

/** Conversations matching every chosen filter, in the order given. */
export function filterConversations<T extends { category: VendorCategory; status: VendorStatus | null }>(
  conversations: readonly T[],
  filters: HubFilters,
): T[] {
  return conversations.filter(
    (c) => (!filters.category || c.category === filters.category) && (!filters.status || c.status === filters.status),
  );
}

/** One line of a message for the list: line breaks and runs of spaces become single spaces. */
export function messagePreview(body: string, maxLength = 100): string {
  const text = body.replace(/\s+/g, " ").trim();
  // Spread, so an emoji at the cut isn't split in half.
  const chars = [...text];
  return chars.length > maxLength ? `${chars.slice(0, maxLength).join("").trimEnd()}…` : text;
}
