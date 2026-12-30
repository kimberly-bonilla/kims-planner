import Link from "next/link";
import { phoneHref, safeWebsiteUrl, vendorCategoryLabel, websiteLabel } from "@kims-planner/core";
import type { SavedVendor } from "@/lib/saved-vendors";

const link = "inline-flex min-h-11 items-center underline underline-offset-4 [overflow-wrap:anywhere]";

/** "Your vendors" (CNF-3): everyone confirmed, with how to reach them. Nothing until there's one. */
export function ConfirmedVendorsCard({ eventId, vendors }: { eventId: string; vendors: SavedVendor[] }) {
  const confirmed = vendors
    .filter((v) => v.status === "confirmed")
    .sort((a, b) => vendorCategoryLabel(a.category).localeCompare(vendorCategoryLabel(b.category)) || a.business_name.localeCompare(b.business_name));
  if (confirmed.length === 0) return null;

  return (
    <section aria-labelledby="your-vendors" className="flex flex-col gap-2 rounded-lg border border-rosy/40 bg-white p-5 shadow-sm">
      <h2 id="your-vendors" className="font-serif text-xl font-medium text-plum">
        Your vendors
      </h2>
      <ul className="flex flex-col divide-y divide-rosy/30 text-sm text-plum">
        {confirmed.map((v) => {
          const website = safeWebsiteUrl(v.contact.website);
          return (
            <li key={v.id} className="flex flex-col gap-1 py-3 last:pb-0">
              <p className="font-medium [overflow-wrap:anywhere]">{v.business_name}</p>
              <p>{vendorCategoryLabel(v.category, "singular")}</p>
              <p className="flex flex-wrap gap-x-5">
                {v.contact.email && (
                  <a href={`mailto:${v.contact.email}`} className={link}>
                    {v.contact.email}
                  </a>
                )}
                {v.contact.phone && (
                  <a href={phoneHref(v.contact.phone)} className={link}>
                    {v.contact.phone}
                  </a>
                )}
                {website && (
                  <a href={website} target="_blank" rel="noopener noreferrer" className={link}>
                    {websiteLabel(website)}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                )}
              </p>
              {v.budget_line?.needs_price && (
                <p>
                  <Link href={`/app/events/${eventId}/budget`} className={link}>
                    Add the price you agreed<span className="sr-only"> with {v.business_name}</span>
                  </Link>
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
