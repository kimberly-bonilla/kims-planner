import type { RsvpCounts } from "@kims-planner/core";

const items: { key: keyof RsvpCounts; label: string }[] = [
  { key: "invited", label: "Invited" },
  { key: "attending", label: "Attending" },
  { key: "declined", label: "Declined" },
  { key: "pending", label: "Pending" },
];

/** The four totals shown above the guest table (GST-4). */
export function RsvpTotals({ counts }: { counts: RsvpCounts }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="RSVP totals">
      {items.map(({ key, label }) => (
        <div key={key} className="rounded-lg border border-rosy/40 bg-white px-4 py-3">
          <dt className="text-xs font-medium uppercase tracking-[0.2em] text-cloak">{label}</dt>
          <dd className="mt-1 font-serif text-3xl font-medium leading-none text-plum tabular-nums lining-nums" data-testid={`total-${key}`}>
            {counts[key]}
          </dd>
        </div>
      ))}
    </dl>
  );
}
