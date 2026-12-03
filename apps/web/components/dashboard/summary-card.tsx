import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * A dashboard summary tile: title, a big value, a line of detail and an
 * optional link. Without a value it shows `emptyText` (and "Coming soon"
 * when the feature isn't built yet). Later slices fill these in:
 * Guests & RSVPs (Slice 4), Budget (Slice 5), Coming up (Slice 11).
 */
export function SummaryCard({
  title,
  value,
  detail,
  emptyText,
  href,
  linkLabel,
  comingSoon = false,
  className,
}: {
  title: string;
  value?: string;
  detail?: string;
  emptyText?: string;
  href?: string;
  linkLabel?: string;
  comingSoon?: boolean;
  className?: string;
}) {
  const headingId = `summary-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section
      aria-labelledby={headingId}
      className={cn("flex flex-col gap-3 rounded-lg border border-rosy/40 bg-white p-5 shadow-sm", className)}
    >
      {/* flex-wrap: the badge drops below the title rather than squeezing it. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 id={headingId} className="whitespace-nowrap font-serif text-xl font-medium text-plum">
          {title}
        </h2>
        {comingSoon && (
          <span className="shrink-0 rounded-full bg-chablis px-2.5 py-1 text-xs font-medium text-plum">Coming soon</span>
        )}
      </div>

      {value ? (
        <div>
          <p className="font-serif text-4xl font-medium leading-none text-plum tabular-nums lining-nums">{value}</p>
          {detail && <p className="mt-2 text-sm text-cloak">{detail}</p>}
        </div>
      ) : (
        <p className="text-sm text-cloak">{emptyText}</p>
      )}

      {href && linkLabel && (
        <Link href={href} className="mt-auto text-sm font-medium text-plum underline underline-offset-4">
          {linkLabel}
        </Link>
      )}
    </section>
  );
}
