"use client";

import { useOptimistic, useState, useTransition } from "react";
import { vendorStatusLabel, type VendorStatus } from "@kims-planner/core";
import { saveVendor, unsaveVendor } from "@/app/(app)/app/events/[eventId]/vendors/actions";
import { useEventReadOnly } from "@/components/events/event-read-only";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import { cn } from "@/lib/utils";

function Heart({ filled, className }: { filled: boolean; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={cn("size-5", className)}
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path
        d="M12 20.5s-7.5-4.6-9.2-9.3C1.6 7.9 3.8 4.5 7.3 4.5c2 0 3.6 1.1 4.7 2.7 1.1-1.6 2.7-2.7 4.7-2.7 3.5 0 5.7 3.4 4.5 6.7-1.7 4.7-9.2 9.3-9.2 9.3Z"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Save a vendor to the event's My vendors list, or remove it (VND-3).
 * - "icon": a heart toggle on directory cards (aria-pressed, fixed name).
 * - "button": a labelled button on the vendor profile.
 * Changes show instantly and roll back if the server refuses. Removing a
 * vendor that has moved past Saved asks first, because its status is lost.
 */
export function FavoriteButton({
  eventId,
  vendorId,
  vendorName,
  status,
  variant = "icon",
  className,
}: {
  eventId: string;
  vendorId: string;
  vendorName: string;
  /** null when the vendor isn't saved to this event. */
  status: VendorStatus | null;
  variant?: "icon" | "button";
  className?: string;
}) {
  const readOnly = useEventReadOnly();
  const [saved, setSaved] = useOptimistic(status !== null);
  const [, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    setError(null);
    startTransition(async () => {
      setSaved(true);
      const result = await saveVendor(eventId, vendorId);
      if (result.ok) setMessage(`${vendorName} was saved to My vendors.`);
      else setError(result.message);
    });
  };

  const remove = async () => {
    setError(null);
    const result = await unsaveVendor(eventId, vendorId);
    if (result.ok) setMessage(`${vendorName} was removed from My vendors.`);
    return result;
  };

  const onClick = () => {
    if (!saved) return save();
    if (status !== null && status !== "saved") return setConfirming(true);
    startTransition(async () => {
      setSaved(false);
      const result = await remove();
      if (!result.ok) setError(result.message);
    });
  };

  // A read-only event (Slice 13b): show whether it's saved, without the toggle.
  if (readOnly) {
    if (!saved) return null;
    return variant === "icon" ? (
      <span className={cn("flex size-11 items-center justify-center rounded-full bg-white/90 text-plum", className)}>
        <Heart filled />
        <span className="sr-only">{vendorName} is in My vendors</span>
      </span>
    ) : (
      <p className={cn("text-sm font-medium text-plum", className)}>In My vendors</p>
    );
  }

  return (
    <>
      {variant === "icon" ? (
        <button
          type="button"
          aria-pressed={saved}
          onClick={onClick}
          className={cn(
            "flex size-11 items-center justify-center rounded-full bg-white/90 text-plum hover:bg-chablis",
            className,
          )}
        >
          <Heart filled={saved} />
          <span className="sr-only">Save {vendorName}</span>
        </button>
      ) : (
        // transition-none: the style swaps instantly when saved, instead of fading
        // through colours that are briefly too faint to read (caught by axe on phones).
        <Button
          type="button"
          variant={saved ? "outline" : "default"}
          onClick={onClick}
          className={cn("transition-none", className)}
        >
          <Heart filled={saved} />
          {saved ? "Remove from My vendors" : "Save to My vendors"}
        </Button>
      )}
      {/* Announced to screen readers; errors are shown too. */}
      <span role="status" className="sr-only">
        {message}
      </span>
      {error && (
        <span role="alert" className="text-sm font-medium text-plum">
          {error}
        </span>
      )}
      <ConfirmDeleteDialog
        open={confirming}
        title={`Remove ${vendorName} from My vendors?`}
        description={`Its status (${status ? vendorStatusLabel(status) : ""}) and any comparison notes will be lost. You can save it again from the directory.`}
        confirmLabel="Remove"
        pendingLabel="Removing…"
        onConfirm={remove}
        onClose={() => setConfirming(false)}
      />
    </>
  );
}
