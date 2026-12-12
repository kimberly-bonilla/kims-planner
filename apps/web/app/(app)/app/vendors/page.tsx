import type { Metadata } from "next";
import Link from "next/link";
import { hasVendorFilters, parseVendorSearch, vendorSearchTitle } from "@kims-planner/core";
import { EventReadOnlyProvider } from "@/components/events/event-read-only";
import { VendorDirectory } from "@/components/vendors/vendor-directory";
import { VendorTabs } from "@/components/vendors/vendor-tabs";
import { requireUser } from "@/lib/auth";
import { getEventAccess } from "@/lib/event-access";
import { getMyEvents, pickCurrentEvent } from "@/lib/events";
import { getSavedVendorStatuses } from "@/lib/saved-vendors";
import { getVendorCities, searchVendors } from "@/lib/vendors";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const search = parseVendorSearch(await searchParams);
  return { title: hasVendorFilters(search) ? `${vendorSearchTitle(search)} · Vendor directory` : "Vendor directory" };
}

/** Vendor directory (VND-1). Filters live in the URL, so results are shareable and Back works. */
export default async function VendorsPage({ searchParams }: Props) {
  const search = parseVendorSearch(await searchParams);
  const [{ vendors, total }, cities, events, user] = await Promise.all([
    searchVendors(search),
    getVendorCities(),
    getMyEvents(),
    requireUser(),
  ]);
  // Favorites go to the current event (the one picked in the event switcher).
  const eventId = pickCurrentEvent(events, user.activeEventId)?.id ?? null;
  const [savedStatuses, access] = eventId
    ? await Promise.all([getSavedVendorStatuses(eventId), getEventAccess(eventId)])
    : [{}, null];

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-serif text-3xl text-plum md:text-4xl">Vendor directory</h1>
        {/* Plum, not cloak: this sits on the pink app background (contrast rule in globals.css). */}
        <p className="text-sm text-plum">Find bakers, photographers, florists and more for your event.</p>
      </div>
      {eventId ? (
        <VendorTabs current="directory" eventId={eventId} savedCount={Object.keys(savedStatuses).length} />
      ) : (
        <p className="text-sm text-plum">
          <Link href="/app/events/new" className="font-medium underline underline-offset-4">
            Create your event
          </Link>{" "}
          to save vendors you like and track who you&rsquo;ve contacted.
        </p>
      )}
      <EventReadOnlyProvider readOnly={access ? !access.editable : false}>
        <VendorDirectory
          search={search}
          cities={cities}
          vendors={vendors}
          total={total}
          eventId={eventId}
          savedStatuses={savedStatuses}
        />
      </EventReadOnlyProvider>
    </div>
  );
}
