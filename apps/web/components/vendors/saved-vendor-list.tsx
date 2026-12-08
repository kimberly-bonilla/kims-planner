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
import { setSavedVendorStatus, unsaveVendor } from "@/app/(app)/app/events/[eventId]/vendors/actions";
import { FormMessage } from "@/components/forms/field";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import type { SavedVendor } from "@/lib/saved-vendors";
import { VendorStatusSelect } from "./vendor-status";

/** My vendors: saved vendors grouped by category, with status and remove (VND-3, VST-1). */
export function SavedVendorList({ eventId, vendors }: { eventId: string; vendors: SavedVendor[] }) {
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<SavedVendor | null>(null);
  const [, startTransition] = useTransition();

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
      const result = await setSavedVendorStatus(eventId, vendor.id, status);
      if (result.ok) setAnnouncement(`${vendor.business_name} is now ${vendorStatusLabel(status).toLowerCase()}.`);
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
                className="flex flex-col gap-3 rounded-lg border border-rosy/40 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <Link
                    href={`/app/vendors/${vendor.vendor_id}`}
                    className="font-serif text-xl font-medium text-plum underline-offset-4 hover:underline"
                  >
                    {vendor.business_name}
                  </Link>
                  <p className="text-sm text-cloak">{vendor.city}</p>
                </div>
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
            ? `Its status (${vendorStatusLabel(removing.status)}) will be lost. You can save it again from the directory.`
            : "You can save it again from the directory."
        }
        confirmLabel="Remove"
        pendingLabel="Removing…"
        onConfirm={async () => {
          if (!removing) return { ok: true };
          const result = await unsaveVendor(eventId, removing.vendor_id);
          if (result.ok) setAnnouncement(`${removing.business_name} was removed from My vendors.`);
          return result;
        }}
        onClose={() => setRemoving(null)}
      />
    </div>
  );
}
