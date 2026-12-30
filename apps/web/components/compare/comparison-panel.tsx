import Link from "next/link";
import { COMPARISON_FIELDS, compareHref, hasComparisonNotes, vendorCategoryLabel, type ComparisonNotes, type VendorCategory } from "@kims-planner/core";
import { ComparisonCell } from "./comparison-cell";

/** The same notes as the comparison page, to fill in while reading a vendor's messages. */
export function ComparisonPanel({
  eventId,
  savedVendorId,
  vendorName,
  category,
  notes,
  editable,
}: {
  eventId: string;
  savedVendorId: string;
  vendorName: string;
  category: VendorCategory;
  notes: ComparisonNotes;
  editable: boolean;
}) {
  if (!editable && !hasComparisonNotes(notes)) return null;
  return (
    <details className="border-b border-rosy/30 px-4 sm:px-6">
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-plum [overflow-wrap:anywhere]">
        Comparison notes{notes.price && <span className="font-normal"> · {notes.price}</span>}
      </summary>
      <div className="flex flex-col gap-4 pb-4 sm:pb-6">
        {editable && <p className="text-sm text-plum">Write down what they told you. It saves as you type and shows when you compare vendors.</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          {COMPARISON_FIELDS.map((f) => (
            <ComparisonCell key={f.key} eventId={eventId} savedVendorId={savedVendorId} vendorName={vendorName} field={f.key} value={notes[f.key]} editable={editable} />
          ))}
        </div>
        <Link href={compareHref(eventId, category)} className="inline-flex min-h-11 items-center self-start text-sm font-medium text-plum underline underline-offset-4">
          Compare {vendorCategoryLabel(category).toLowerCase()}
        </Link>
      </div>
    </details>
  );
}
