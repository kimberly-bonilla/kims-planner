import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { hubHref, parseHubFilters } from "@kims-planner/core";
import { HubPageView } from "@/components/messages/hub-page-view";
import { getEventOr404 } from "@/lib/events";

export const metadata: Metadata = { title: "Messages" };

type Props = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Every vendor conversation in the event, across all its inquiries (HUB-3). */
export default async function HubPage({ params, searchParams }: Props) {
  const event = await getEventOr404((await params).eventId);
  const query = await searchParams;
  const filters = parseHubFilters(query);
  // Reply notifications link here with ?conversation=<id> (see the hub migration).
  const conversation = z.uuid().safeParse(query.conversation);
  if (conversation.success) redirect(hubHref(event.id, filters, conversation.data));

  return <HubPageView eventId={event.id} filters={filters} />;
}
