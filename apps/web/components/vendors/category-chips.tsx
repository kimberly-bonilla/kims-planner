import Link from "next/link";
import { VENDOR_CATEGORIES, vendorSearchHref, type VendorSearch } from "@kims-planner/core";
import { cn } from "@/lib/utils";

/**
 * Category filter as links (VND-1), so each filter has its own shareable URL
 * and the back button works. Scrolls sideways on phones; `relative` keeps it
 * from widening the page.
 */
export function CategoryChips({ search }: { search: VendorSearch }) {
  const chips = [{ value: null, label: "All" }, ...VENDOR_CATEGORIES];
  return (
    <nav aria-label="Vendor categories" className="relative -mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
      <ul className="flex w-max gap-2 pb-1 md:w-auto md:flex-wrap">
        {chips.map((chip) => {
          const active = search.category === chip.value;
          return (
            <li key={chip.label}>
              <Link
                href={vendorSearchHref(search, { category: chip.value })}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-11 items-center whitespace-nowrap rounded-full border px-4 text-sm font-medium",
                  active
                    ? "border-plum bg-plum text-white"
                    : "border-rosy/60 bg-white text-plum hover:border-plum hover:bg-chablis",
                )}
              >
                {chip.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
