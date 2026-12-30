import Link from "next/link";
import { phoneHref, safeWebsiteUrl, vendorCategoryLabel, websiteLabel } from "@kims-planner/core";
import { ConfirmVendorButton } from "@/components/vendors/confirm-vendor-button";
import { StatusBadge } from "@/components/vendors/vendor-status";
import type { ConversationThread } from "@/lib/messages";
import type { SavedVendor } from "@/lib/saved-vendors";

const link = "inline-flex min-h-11 items-center break-all text-plum underline underline-offset-4";

/** Who the conversation is with: status, contact details, the way back to the inquiry, and Confirm Vendor. */
export function VendorHeader({ thread, savedVendor, eventId }: { thread: ConversationThread; savedVendor: SavedVendor | null; eventId: string }) {
  const website = safeWebsiteUrl(thread.website);
  return (
    <header className="flex flex-col gap-2 border-b border-rosy/30 p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 id="thread-heading" className="min-w-0 break-words font-serif text-2xl text-plum md:text-3xl">
          {thread.vendorName}
        </h2>
        {thread.status && <StatusBadge status={thread.status} />}
      </div>
      <p className="text-sm text-plum">
        {vendorCategoryLabel(thread.category, "singular")}
        {!thread.status && " · No longer in My vendors"}
      </p>
      <ul className="flex flex-wrap gap-x-5 text-sm" aria-label="Contact details">
        {thread.email && (
          <li>
            <a href={`mailto:${thread.email}`} className={link}>
              {thread.email}
            </a>
          </li>
        )}
        {thread.phone && (
          <li>
            <a href={phoneHref(thread.phone)} className={link}>
              {thread.phone}
            </a>
          </li>
        )}
        {website && (
          <li>
            <a href={website} target="_blank" rel="noopener noreferrer" className={link}>
              {websiteLabel(website)}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </li>
        )}
      </ul>
      <p className="flex flex-wrap gap-x-5 text-sm">
        <Link href={`/app/events/${eventId}/inquiries/${thread.inquiryId}`} className={link}>
          Open the inquiry
        </Link>
        {thread.vendorId && (
          <Link href={`/app/vendors/${thread.vendorId}`} className={link}>
            View profile
          </Link>
        )}
      </p>
      {savedVendor && <ConfirmVendorButton eventId={eventId} vendor={savedVendor} priceNote={thread.comparison?.notes.price ?? ""} />}
    </header>
  );
}
