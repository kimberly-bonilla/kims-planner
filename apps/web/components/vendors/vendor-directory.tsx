import Link from "next/link";
import {
  VENDOR_PAGE_SIZE,
  hasVendorFilters,
  vendorResultsSummary,
  vendorSearchHref,
  vendorSearchTitle,
  type VendorSearch,
  type VendorStatus,
} from "@kims-planner/core";
import { Button } from "@/components/ui/button";
import type { VendorListItem } from "@/lib/vendors";
import { CategoryChips } from "./category-chips";
import { VendorCard } from "./vendor-card";
import { VendorFilters } from "./vendor-filters";

/** The directory page body: filters, results and pages (VND-1). Data comes from the server page. */
export function VendorDirectory({
  search,
  cities,
  vendors,
  total,
  eventId,
  savedStatuses,
}: {
  search: VendorSearch;
  cities: string[];
  vendors: VendorListItem[];
  total: number;
  /** The event hearts save to; null before the user has one (no hearts). */
  eventId: string | null;
  /** vendor id → status, for vendors already saved to the event. */
  savedStatuses: Record<string, VendorStatus>;
}) {
  const filtered = hasVendorFilters(search);
  const pageCount = Math.max(1, Math.ceil(total / VENDOR_PAGE_SIZE));
  // The current search, passed to profiles so "Back to results" returns here.
  const from = vendorSearchHref(search).split("?")[1] ?? "";

  return (
    <div className="flex flex-col gap-5">
      <VendorFilters search={search} cities={cities} />
      <CategoryChips search={search} />

      <section aria-labelledby="vendor-results-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="vendor-results-heading" className="font-serif text-2xl text-plum">
            {vendorSearchTitle(search)}
          </h2>
          {/* Announced to screen readers when the results change. */}
          <p role="status" className="text-sm text-plum tabular-nums lining-nums">
            {vendorResultsSummary(total, search.q)}
          </p>
        </div>

        {vendors.length > 0 ? (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {vendors.map((vendor) => (
              <li key={vendor.id}>
                <VendorCard vendor={vendor} from={from} eventId={eventId} status={savedStatuses[vendor.id] ?? null} />
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-start gap-3 rounded-lg border border-rosy/40 bg-white p-6 shadow-sm">
            {search.page > 1 ? (
              <>
                <p className="text-plum">There&rsquo;s nothing on this page.</p>
                <Button asChild variant="outline">
                  <Link href={vendorSearchHref(search, { page: 1 })}>Go to the first page</Link>
                </Button>
              </>
            ) : filtered ? (
              <>
                <p className="text-plum">No vendors match your search.</p>
                <p className="text-sm text-cloak">Try another word, a different city, or a different category.</p>
                <Button asChild variant="outline">
                  <Link href="/app/vendors">Clear filters</Link>
                </Button>
              </>
            ) : (
              <>
                <p className="text-plum">The vendor directory is being filled in.</p>
                <p className="text-sm text-cloak">Check back soon for bakers, photographers, florists and more.</p>
              </>
            )}
          </div>
        )}

        {filtered && vendors.length > 0 && (
          <p className="text-sm text-plum">
            <Link href="/app/vendors" className="font-medium underline underline-offset-4">
              Clear filters
            </Link>
          </p>
        )}

        {pageCount > 1 && (
          <nav aria-label="Pages" className="flex items-center justify-between gap-3">
            {search.page > 1 ? (
              <Button asChild variant="outline">
                <Link href={vendorSearchHref(search, { page: search.page - 1 })}>Previous page</Link>
              </Button>
            ) : (
              <span />
            )}
            <p className="text-sm text-plum tabular-nums lining-nums">
              Page {search.page} of {pageCount}
            </p>
            {search.page < pageCount ? (
              <Button asChild variant="outline">
                <Link href={vendorSearchHref(search, { page: search.page + 1 })}>Next page</Link>
              </Button>
            ) : (
              <span />
            )}
          </nav>
        )}
      </section>
    </div>
  );
}
