import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { parseHubFilters } from "@kims-planner/core";
import { HubPageView } from "@/components/messages/hub-page-view";
import { getEventAccess } from "@/lib/event-access";
import { getEventOr404 } from "@/lib/events";
import { getConversationThread } from "@/lib/messages";

export const metadata: Metadata = { title: "Conversation" };

type Props = {
  params: Promise<{ eventId: string; inquiryVendorId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** One vendor's conversation, beside the list on wide screens. */
export default async function ConversationPage({ params, searchParams }: Props) {
  const { eventId, inquiryVendorId } = await params;
  const event = await getEventOr404(eventId);
  const filters = parseHubFilters(await searchParams);
  const { premium } = await getEventAccess(event.id);
  // Without Premium the page shows the upgrade prompt, so nothing is loaded.
  const thread = premium ? await getConversationThread(event.id, inquiryVendorId) : null;
  if (premium && !thread) notFound();

  return <HubPageView eventId={event.id} filters={filters} thread={thread} />;
}
