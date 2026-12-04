import Link from "next/link";
import { vendorCategoryLabel } from "@kims-planner/core";
import type { VendorListItem } from "@/lib/vendors";

/**
 * One vendor in the directory. The whole card is clickable through the
 * heading link's stretched ::after, so there is a single link per card
 * (one tab stop, one clear name for screen readers).
 */
export function VendorCard({ vendor, from }: { vendor: VendorListItem; from: string }) {
  const href = from ? `/app/vendors/${vendor.id}?from=${encodeURIComponent(from)}` : `/app/vendors/${vendor.id}`;
  return (
    <article className="relative flex h-full flex-col gap-2 rounded-lg border border-rosy/40 bg-white p-5 shadow-sm transition-colors hover:border-plum has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-plum">
      <p className="text-xs font-medium uppercase tracking-[0.2em] text-cloak">
        {vendorCategoryLabel(vendor.category, "singular")} · {vendor.city}
      </p>
      <h3 className="font-serif text-2xl font-medium leading-tight text-plum">
        <Link href={href} className="after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none">
          {vendor.business_name}
        </Link>
      </h3>
      {vendor.description && <p className="line-clamp-3 text-sm text-cloak">{vendor.description}</p>}
    </article>
  );
}
