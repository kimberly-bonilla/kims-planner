import type { Metadata } from "next";
import { hasVendorFilters, parseVendorSearch, vendorSearchTitle } from "@kims-planner/core";
import { VendorDirectory } from "@/components/vendors/vendor-directory";
import { getVendorCities, searchVendors } from "@/lib/vendors";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const search = parseVendorSearch(await searchParams);
  return { title: hasVendorFilters(search) ? `${vendorSearchTitle(search)} · Vendor directory` : "Vendor directory" };
}

/** Vendor directory (VND-1). Filters live in the URL, so results are shareable and Back works. */
export default async function VendorsPage({ searchParams }: Props) {
  const search = parseVendorSearch(await searchParams);
  const [{ vendors, total }, cities] = await Promise.all([searchVendors(search), getVendorCities()]);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-serif text-3xl text-plum md:text-4xl">Vendor directory</h1>
        {/* Plum, not cloak: this sits on the pink app background (contrast rule in globals.css). */}
        <p className="text-sm text-plum">Find bakers, photographers, florists and more for your event.</p>
      </div>
      <VendorDirectory search={search} cities={cities} vendors={vendors} total={total} />
    </div>
  );
}
