import Link from "next/link";
import { compareHref, hasComparisonNotes, type ComparisonGroup } from "@kims-planner/core";
import { UpgradePrompt } from "@/components/premium/upgrade-prompt";
import { VendorTabs } from "@/components/vendors/vendor-tabs";
import type { SavedVendor } from "@/lib/saved-vendors";
import { cn } from "@/lib/utils";
import { ComparisonTable } from "./comparison-table";

const link = "font-medium underline underline-offset-4";

export function ComparePageView({
  eventId,
  groups,
  group,
  premium,
  savedVendors,
}: {
  eventId: string;
  groups: ComparisonGroup[];
  /** The category being shown. */
  group: ComparisonGroup | null;
  premium: boolean;
  savedVendors: SavedVendor[];
}) {
  // Without Premium, notes written before stay readable.
  const hasNotes = groups.some((g) => g.vendors.some((v) => hasComparisonNotes(v.notes)));
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-serif text-3xl text-plum md:text-4xl">Compare vendors</h1>
        <p className="text-sm text-plum">Write down what each vendor told you, and see them side by side.</p>
      </div>
      <VendorTabs current="compare" eventId={eventId} savedCount={savedVendors.length} />

      {!premium && (
        <UpgradePrompt
          title={hasNotes ? "Keep comparing with Premium" : "Compare vendors side by side"}
          description={
            hasNotes
              ? "Your notes are still here to read. With Premium you can change them and add more."
              : "With Premium, put each vendor's price, availability and services next to each other before you decide."
          }
        />
      )}

      {(premium || hasNotes) &&
        (group ? (
          <>
            {groups.length > 1 && (
              <nav aria-label="Categories to compare">
                <ul className="flex flex-wrap gap-2">
                  {groups.map((g) => (
                    <li key={g.category}>
                      <Link
                        href={compareHref(eventId, g.category)}
                        aria-current={g.category === group.category ? "page" : undefined}
                        className={cn(
                          "flex h-11 items-center whitespace-nowrap rounded-full border px-4 text-sm font-medium tabular-nums lining-nums",
                          g.category === group.category ? "border-plum bg-plum text-white" : "border-rosy/60 bg-white text-plum hover:border-plum hover:bg-chablis",
                        )}
                      >
                        {g.label} ({g.vendors.length})
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
            {group.vendors.length > 0 ? (
              <ComparisonTable eventId={eventId} group={group} savedVendors={savedVendors} editable={premium} />
            ) : (
              <div className="rounded-lg border border-rosy/40 bg-white p-6 shadow-sm">
                <p className="text-plum">No {group.label.toLowerCase()} have replied yet.</p>
              </div>
            )}
            {group.waiting > 0 && (
              <p className="text-sm text-plum" data-testid="waiting">
                {group.waiting === 1 ? "1 vendor you contacted hasn't" : `${group.waiting} vendors you contacted haven't`} replied yet. They&rsquo;ll show here when they do.
              </p>
            )}
          </>
        ) : (
          <div className="flex flex-col items-start gap-2 rounded-lg border border-rosy/40 bg-white p-6 shadow-sm">
            <p className="text-plum">Nothing to compare yet.</p>
            <p className="text-sm text-plum">
              Vendors show here once they reply to an{" "}
              <Link href={`/app/events/${eventId}/inquiries`} className={link}>
                inquiry
              </Link>
              , or when you mark them Replied in{" "}
              <Link href={`/app/events/${eventId}/vendors`} className={link}>
                My vendors
              </Link>
              .
            </p>
          </div>
        ))}
    </div>
  );
}
