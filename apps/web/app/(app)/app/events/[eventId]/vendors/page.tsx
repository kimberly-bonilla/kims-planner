import type { Metadata } from "next";
import Link from "next/link";
import { PremiumBadge } from "@/components/premium/premium-badge";
import { SavedVendorList } from "@/components/vendors/saved-vendor-list";
import { VendorTabs } from "@/components/vendors/vendor-tabs";
import { Button } from "@/components/ui/button";
import { getEventAccess } from "@/lib/event-access";
import { getEventOr404 } from "@/lib/events";
import { getSavedVendors } from "@/lib/saved-vendors";

export const metadata: Metadata = { title: "My vendors" };

type Params = { params: Promise<{ eventId: string }> };

/** My vendors (VND-3, VST-1): the vendors saved to this event, with their status. */
export default async function MyVendorsPage({ params }: Params) {
  const event = await getEventOr404((await params).eventId);
  const [{ vendors, unlistedCount }, access] = await Promise.all([getSavedVendors(event.id), getEventAccess(event.id)]);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-serif text-3xl text-plum md:text-4xl">My vendors</h1>
        {/* Plum, not cloak: this sits on the pink app background (contrast rule in globals.css). */}
        <p className="text-sm text-plum">Keep track of who you&rsquo;ve contacted, who replied, and who you&rsquo;ve booked.</p>
      </div>
      <VendorTabs current="saved" eventId={event.id} savedCount={vendors.length} />

      {vendors.length > 0 && access.editable && (
        // Free users see what Premium adds on the next page (OUT-1).
        <Button asChild variant={access.premium ? "default" : "outline"} className="self-start">
          <Link href={`/app/events/${event.id}/inquiries/new`}>
            Contact vendors{!access.premium && <PremiumBadge className="ml-2" />}
          </Link>
        </Button>
      )}

      {vendors.length > 0 ? (
        <SavedVendorList eventId={event.id} vendors={vendors} />
      ) : (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-rosy/40 bg-white p-6 shadow-sm">
          <p className="text-plum">You haven&rsquo;t saved any vendors yet.</p>
          <p className="text-sm text-cloak">Tap the heart on a vendor in the directory to save it here.</p>
          <Button asChild>
            <Link href="/app/vendors">Find vendors</Link>
          </Button>
        </div>
      )}

      {unlistedCount > 0 && (
        <p className="text-sm text-plum">
          {unlistedCount === 1
            ? "1 saved vendor is no longer listed in the directory, so it isn't shown here."
            : `${unlistedCount} saved vendors are no longer listed in the directory, so they aren't shown here.`}
        </p>
      )}
    </div>
  );
}
