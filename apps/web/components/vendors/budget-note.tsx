import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { SavedVendor } from "@/lib/saved-vendors";

/**
 * What a confirmed vendor says about the budget (BUD-4): add the agreed
 * price, it's already in, or there's no line yet (with a button).
 */
export function BudgetNote({
  vendor,
  budgetHref,
  creating,
  onCreateLine,
  readOnly,
}: {
  vendor: SavedVendor;
  budgetHref: string;
  creating: boolean;
  onCreateLine: () => void;
  readOnly: boolean;
}) {
  if (vendor.budget_line?.needs_price) {
    return (
      <p className="text-sm text-plum">
        {/* Its own element, so the sentence can be found apart from the link. */}
        <span>Add the price you agreed in your {vendor.budget_line.category} budget.</span>{" "}
        <Link href={budgetHref} className="font-medium underline underline-offset-4">
          Go to Budget
        </Link>
      </p>
    );
  }
  if (vendor.budget_line) {
    return <p className="text-sm text-plum">The price is in your {vendor.budget_line.category} budget.</p>;
  }
  if (readOnly) return <p className="text-sm text-plum">Not in your budget.</p>;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <p className="text-sm text-plum">Not in your budget yet.</p>
      <Button type="button" variant="outline" size="sm" className="h-11" onClick={onCreateLine} disabled={creating}>
        {creating ? "Adding…" : `Add a ${vendor.budget_category} budget line`}
        <span className="sr-only"> for {vendor.business_name}</span>
      </Button>
    </div>
  );
}
