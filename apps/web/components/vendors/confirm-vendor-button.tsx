"use client";

import { useRef, useState, useTransition } from "react";
import { confirmVendor } from "@/app/(app)/app/events/[eventId]/vendors/actions";
import { useEventReadOnly } from "@/components/events/event-read-only";
import { FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import type { SavedVendor } from "@/lib/saved-vendors";
import { BudgetNote } from "./budget-note";
import { ConfirmVendorDialog } from "./confirm-vendor-dialog";

/**
 * Confirm Vendor (CNF-1), in a conversation and when comparing. Once
 * confirmed, what to do about the budget takes the button's place.
 */
export function ConfirmVendorButton({ eventId, vendor, priceNote }: { eventId: string; vendor: SavedVendor; priceNote: string }) {
  const readOnly = useEventReadOnly();
  const [open, setOpen] = useState(false);
  const [creating, startCreating] = useTransition();
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState<string | null>(null);
  const region = useRef<HTMLDivElement>(null);
  const confirmed = vendor.status === "confirmed";
  if (readOnly && !confirmed) return null;

  const createLine = () =>
    startCreating(async () => {
      setError(null);
      try {
        const result = await confirmVendor(eventId, vendor.id, true);
        if (!result.ok) return setError(result.message);
        setAnnouncement(`Added a ${vendor.budget_category} budget line for ${vendor.business_name}.`);
        region.current?.focus();
      } catch {
        setError("We couldn't reach the app. Check your connection and try again.");
      }
    });

  return (
    // Takes the focus when the button it was on goes away.
    <div ref={region} tabIndex={-1} className="flex flex-col items-start gap-2 outline-none" data-testid={`confirm-${vendor.id}`}>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {confirmed ? (
        <BudgetNote vendor={vendor} budgetHref={`/app/events/${eventId}/budget`} creating={creating} onCreateLine={createLine} readOnly={readOnly} />
      ) : (
        <Button type="button" onClick={() => setOpen(true)}>
          Confirm Vendor<span className="sr-only"> {vendor.business_name}</span>
        </Button>
      )}
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <ConfirmVendorDialog
        eventId={eventId}
        vendor={vendor}
        priceNote={priceNote}
        open={open}
        onClose={() => setOpen(false)}
        onConfirmed={(message) => {
          setOpen(false);
          setAnnouncement(message);
          // After the dialog has closed and tried to return focus to the old button.
          setTimeout(() => region.current?.focus(), 50);
        }}
      />
    </div>
  );
}
