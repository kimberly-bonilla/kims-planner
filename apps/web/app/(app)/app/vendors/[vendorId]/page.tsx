import type { Metadata } from "next";
import { eventTypeLabel, parseVendorSearch, vendorEmailHref, vendorSearchHref, type VendorStatus } from "@kims-planner/core";
import { EventReadOnlyProvider } from "@/components/events/event-read-only";
import { VendorProfileView } from "@/components/vendors/vendor-profile";
import { isAdmin, requireUser } from "@/lib/auth";
import { getEventAccess } from "@/lib/event-access";
import { getMyEvents, pickCurrentEvent } from "@/lib/events";
import { getSavedVendorStatuses } from "@/lib/saved-vendors";
import { getVendorOr404 } from "@/lib/vendors";

type Props = {
  params: Promise<{ vendorId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const vendor = await getVendorOr404((await params).vendorId);
  return { title: vendor.business_name };
}

/** Vendor profile (VND-2). Another vendor id, or an unpublished one, is a 404. */
export default async function VendorProfilePage({ params, searchParams }: Props) {
  const vendor = await getVendorOr404((await params).vendorId);
  // "Back to vendors" returns to the search the person came from. The value is
  // re-parsed and rebuilt, so it can only ever point at the directory.
  const from = (await searchParams).from;
  const backHref = vendorSearchHref(parseVendorSearch(Object.fromEntries(new URLSearchParams(typeof from === "string" ? from : ""))));

  const [admin, events, user] = await Promise.all([isAdmin(), getMyEvents(), requireUser()]);
  // Favorites go to the current event (the one picked in the event switcher).
  const event = pickCurrentEvent(events, user.activeEventId);
  const eventId = event?.id ?? null;
  const [statuses, access]: [Record<string, VendorStatus>, Awaited<ReturnType<typeof getEventAccess>> | null] = eventId
    ? await Promise.all([getSavedVendorStatuses(eventId), getEventAccess(eventId)])
    : [{}, null];
  const status = statuses[vendor.id] ?? null;
  // A message about the current event, ready to send from the user's own email app.
  const emailHref = vendor.contact_email
    ? vendorEmailHref({
        email: vendor.contact_email,
        vendorName: vendor.business_name,
        category: vendor.category,
        eventType: event ? eventTypeLabel(event.type, event.custom_type) : null,
        eventDate: event?.event_date ?? null,
        city: event?.city ?? null,
        senderName: user.name,
      })
    : undefined;

  return (
    <EventReadOnlyProvider readOnly={access ? !access.editable : false}>
      <VendorProfileView
        vendor={vendor}
        backHref={backHref}
        isAdmin={admin}
        eventId={eventId}
        status={status}
        emailHref={emailHref}
        premium={access?.premium ?? false}
      />
    </EventReadOnlyProvider>
  );
}
