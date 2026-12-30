"use client";

import { useState, useTransition } from "react";
import { confirmVendor } from "@/app/(app)/app/events/[eventId]/vendors/actions";
import { FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import type { SavedVendor } from "@/lib/saved-vendors";

/** Says what confirming does before doing it. Nothing is sent to the vendor. */
export function ConfirmVendorDialog({
  eventId,
  vendor,
  priceNote,
  open,
  onClose,
  onConfirmed,
}: {
  eventId: string;
  vendor: SavedVendor;
  /** What the user wrote under Price when comparing. A reminder only: it's never put in the budget. */
  priceNote: string;
  open: boolean;
  onClose: () => void;
  onConfirmed: (message: string) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setError(null);
    onClose();
  };

  const confirm = () =>
    startTransition(async () => {
      setError(null);
      try {
        const result = await confirmVendor(eventId, vendor.id);
        if (result.ok) onConfirmed(result.message);
        else setError(result.message);
      } catch {
        setError("We couldn't reach the app. Check your connection and try again.");
      }
    });

  return (
    <Dialog open={open} onClose={close} title={`Confirm ${vendor.business_name}?`}>
      <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-plum">
        <li>They&rsquo;ll be marked Confirmed, and their contact details saved to your event.</li>
        <li>Next, you&rsquo;ll add the price you agreed to your {vendor.budget_category} budget.</li>
        <li>Your messages stay as they are.</li>
      </ul>
      {priceNote && (
        <p className="text-sm text-plum [overflow-wrap:anywhere]">
          Your price note: <strong className="font-medium">{priceNote}</strong>
        </p>
      )}
      <p className="text-sm text-plum">We don&rsquo;t email the vendor, so let them know too.</p>
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={close} disabled={pending}>
          Cancel
        </Button>
        <Button type="button" onClick={confirm} disabled={pending} data-autofocus>
          {pending ? "Confirming…" : "Confirm Vendor"}
        </Button>
      </div>
    </Dialog>
  );
}
