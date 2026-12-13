import type { Metadata } from "next";
import Link from "next/link";
import { inquiryStatusLabel, vendorCategoryLabel } from "@kims-planner/core";
import { UpgradePrompt } from "@/components/premium/upgrade-prompt";
import { Button } from "@/components/ui/button";
import { VendorTabs } from "@/components/vendors/vendor-tabs";
import { getEventAccess } from "@/lib/event-access";
import { getEventOr404 } from "@/lib/events";
import { getInquiries } from "@/lib/inquiries";
import { getSavedVendors } from "@/lib/saved-vendors";

export const metadata: Metadata = { title: "Inquiries" };

type Params = { params: Promise<{ eventId: string }> };

const updated = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

/** The event's inquiries (Slice 14): drafts now, sent ones from Slice 16. */
export default async function InquiriesPage({ params }: Params) {
  const event = await getEventOr404((await params).eventId);
  const [access, inquiries, { vendors }] = await Promise.all([getEventAccess(event.id), getInquiries(event.id), getSavedVendors(event.id)]);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-serif text-3xl text-plum md:text-4xl">Inquiries</h1>
        <p className="text-sm text-plum">Write to several vendors at once, with your details, questions and inspiration photos.</p>
      </div>
      <VendorTabs current="inquiries" eventId={event.id} savedCount={vendors.length} />

      {!access.premium ? (
        <UpgradePrompt
          title="Contact vendors in one go"
          description="With Premium, choose several saved vendors, add your details, questions and inspiration photos, and send one inquiry to all of them."
        >
          {inquiries.length > 0 && (
            <p className="basis-full text-sm text-cloak">
              Your {inquiries.length === 1 ? "inquiry is" : `${inquiries.length} inquiries are`} saved and will be here when you get Premium again.
            </p>
          )}
        </UpgradePrompt>
      ) : (
        <>
          <Button asChild className="self-start">
            <Link href={`/app/events/${event.id}/inquiries/new`}>New inquiry</Link>
          </Button>
          {inquiries.length === 0 ? (
            <div className="flex flex-col items-start gap-2 rounded-lg border border-rosy/40 bg-white p-6 shadow-sm">
              <p className="text-plum">No inquiries yet.</p>
              <p className="text-sm text-cloak">Start one to ask several bakers, florists or photographers the same questions at once.</p>
            </div>
          ) : (
            <ul className="flex flex-col gap-3" aria-label="Inquiries">
              {inquiries.map((inq) => (
                <li key={inq.id}>
                  <Link
                    href={`/app/events/${event.id}/inquiries/${inq.id}`}
                    className="flex flex-col gap-1 rounded-lg border border-rosy/40 bg-white p-4 shadow-sm hover:bg-ivory sm:flex-row sm:items-center sm:justify-between"
                  >
                    <span className="flex flex-col gap-0.5">
                      <span className="font-medium text-plum">
                        {vendorCategoryLabel(inq.category)}: {inq.vendorNames.length} {inq.vendorNames.length === 1 ? "vendor" : "vendors"}
                      </span>
                      <span className="text-sm text-cloak">{inq.vendorNames.join(", ")}</span>
                    </span>
                    <span className="flex items-center gap-3 text-sm text-plum">
                      {inq.photoCount > 0 && <span>{inq.photoCount === 1 ? "1 photo" : `${inq.photoCount} photos`}</span>}
                      <span className="rounded-full bg-chablis px-3 py-1 font-medium">{inquiryStatusLabel(inq.status)}</span>
                      <span className="text-cloak">Updated {updated.format(new Date(inq.updated_at))}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
