"use client";

import Link from "next/link";
import { useMemo, useOptimistic, useState, useTransition } from "react";
import {
  countVendorStatuses,
  groupSavedVendors,
  vendorStatusLabel,
  vendorStatusSummary,
  type VendorStatus,
} from "@kims-planner/core";
import {
  confirmVendor,
  removeSavedVendor,
  setSavedVendorStatus,
} from "@/app/(app)/app/events/[eventId]/vendors/actions";
import { useEventReadOnly } from "@/components/events/event-read-only";
import { FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import type { SavedVendor } from "@/lib/saved-vendors";
import { StatusBadge, VendorStatusSelect } from "./vendor-status";

/**
 * What a confirmed vendor's row says about the budget (BUD-4): add the
 * agreed price, it's already in, or there's no line yet (with a button).
 */
function BudgetNote({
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

/** My vendors: saved vendors grouped by category, with status, budget notes and remove (VND-3, VST-1, VST-2). */
export function SavedVendorList({ eventId, vendors }: { eventId: string; vendors: SavedVendor[] }) {
  const readOnly = useEventReadOnly();
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<SavedVendor | null>(null);
  const [creatingFor, setCreatingFor] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const budgetHref = `/app/events/${eventId}/budget`;

  // Status changes show instantly; the server confirms them (and they roll back on failure).
  const [optimistic, applyStatus] = useOptimistic(vendors, (state, change: { id: string; status: VendorStatus }) =>
    state.map((v) => (v.id === change.id ? { ...v, status: change.status } : v)),
  );

  const groups = useMemo(() => groupSavedVendors(optimistic), [optimistic]);
  const summary = useMemo(() => vendorStatusSummary(countVendorStatuses(optimistic)), [optimistic]);

  const changeStatus = (vendor: SavedVendor, status: VendorStatus) => {
    setError(null);
    startTransition(async () => {
      applyStatus({ id: vendor.id, status });
      // Confirming also saves the vendor's details and flags the budget (one transaction).
      if (status === "confirmed") {
        const result = await confirmVendor(eventId, vendor.id);
        if (result.ok) setAnnouncement(result.message);
        else setError(result.message);
        return;
      }
      const result = await setSavedVendorStatus(eventId, vendor.id, status);
      if (result.ok) setAnnouncement(`${vendor.business_name} is now ${vendorStatusLabel(status).toLowerCase()}.`);
      else setError(result.message);
    });
  };

  const createLine = (vendor: SavedVendor) => {
    setError(null);
    setCreatingFor(vendor.id);
    startTransition(async () => {
      const result = await confirmVendor(eventId, vendor.id, true);
      setCreatingFor(null);
      if (result.ok) setAnnouncement(`Added a ${vendor.budget_category} budget line for ${vendor.business_name}.`);
      else setError(result.message);
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-plum tabular-nums lining-nums" data-testid="saved-vendor-summary">
        {optimistic.length} {optimistic.length === 1 ? "vendor" : "vendors"} · {summary}
      </p>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {error && <FormMessage tone="error">{error}</FormMessage>}

      {groups.map((group) => (
        <section key={group.category} aria-labelledby={`saved-${group.category}`} className="flex flex-col gap-3">
          <h2 id={`saved-${group.category}`} className="font-serif text-2xl text-plum">
            {group.label} <span className="text-base tabular-nums lining-nums">({group.vendors.length})</span>
          </h2>
          <ul className="flex flex-col gap-3">
            {group.vendors.map((vendor) => (
              <li
                key={vendor.id}
                className="flex flex-col gap-3 rounded-lg border border-rosy/40 bg-white p-4 shadow-sm"
                data-testid={`saved-vendor-${vendor.id}`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    {vendor.listed && vendor.vendor_id ? (
                      <Link
                        href={`/app/vendors/${vendor.vendor_id}`}
                        className="font-serif text-xl font-medium text-plum underline-offset-4 hover:underline"
                      >
                        {vendor.business_name}
                      </Link>
                    ) : (
                      <p className="font-serif text-xl font-medium text-plum">{vendor.business_name}</p>
                    )}
                    <p className="text-sm text-cloak">
                      {vendor.city}
                      {!vendor.listed && " · No longer in the directory"}
                    </p>
                  </div>
                  {readOnly ? (
                    <StatusBadge status={vendor.status} />
                  ) : (
                    <div className="flex items-center gap-2">
                      <VendorStatusSelect
                        vendorName={vendor.business_name}
                        status={vendor.status}
                        onChange={(status) => changeStatus(vendor, status)}
                      />
                      <button
                        type="button"
                        onClick={() => setRemoving(vendor)}
                        className="h-11 rounded-md px-3 text-sm font-medium text-plum underline underline-offset-4 hover:bg-chablis"
                      >
                        Remove<span className="sr-only"> {vendor.business_name}</span>
                      </button>
                    </div>
                  )}
                </div>
                {vendor.status === "confirmed" && (
                  <div className="border-t border-rosy/30 pt-3">
                    <BudgetNote
                      vendor={vendor}
                      budgetHref={budgetHref}
                      creating={creatingFor === vendor.id}
                      onCreateLine={() => createLine(vendor)}
                      readOnly={readOnly}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}

      <ConfirmDeleteDialog
        open={removing !== null}
        title={removing ? `Remove ${removing.business_name} from My vendors?` : ""}
        description={
          removing && removing.status !== "saved"
            ? `Its status (${vendorStatusLabel(removing.status)}) and any comparison notes will be lost.${
                removing.listed ? " You can save it again from the directory." : " It's no longer in the directory, so it can't be saved again."
              }`
            : "You can save it again from the directory."
        }
        confirmLabel="Remove"
        pendingLabel="Removing…"
        onConfirm={async () => {
          if (!removing) return { ok: true };
          const result = await removeSavedVendor(eventId, removing.id);
          if (result.ok) setAnnouncement(`${removing.business_name} was removed from My vendors.`);
          return result;
        }}
        onClose={() => setRemoving(null)}
      />
    </div>
  );
}

