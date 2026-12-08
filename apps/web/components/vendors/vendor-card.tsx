import Link from "next/link";
import { vendorCategoryLabel, type VendorStatus } from "@kims-planner/core";
import type { VendorListItem } from "@/lib/vendors";
import { FavoriteButton } from "./favorite-button";

/**
 * One vendor in the directory. The whole card is clickable through the
 * heading link's stretched ::after, so there is a single link per card
 * (one tab stop, one clear name for screen readers). The heart sits above
 * that layer (z-10) so it can be pressed on its own.
 */
export function VendorCard({
  vendor,
  from,
  eventId,
  status,
}: {
  vendor: VendorListItem;
  from: string;
  eventId: string | null;
  status: VendorStatus | null;
}) {
  const href = from ? `/app/vendors/${vendor.id}?from=${encodeURIComponent(from)}` : `/app/vendors/${vendor.id}`;
  return (
    <article className="relative flex h-full flex-col gap-2 rounded-lg border border-rosy/40 bg-white p-5 shadow-sm transition-colors hover:border-plum has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-plum">
      <p className="pr-10 text-xs font-medium uppercase tracking-[0.2em] text-cloak">
        {vendorCategoryLabel(vendor.category, "singular")} · {vendor.city}
      </p>
      <h3 className="pr-10 font-serif text-2xl font-medium leading-tight text-plum">
        <Link href={href} className="after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none">
          {vendor.business_name}
        </Link>
      </h3>
      {vendor.description && <p className="line-clamp-3 text-sm text-cloak">{vendor.description}</p>}
      {eventId && (
        <div className="absolute right-2 top-2 z-10 flex flex-col items-end">
          <FavoriteButton eventId={eventId} vendorId={vendor.id} vendorName={vendor.business_name} status={status} />
        </div>
      )}
    </article>
  );
}
