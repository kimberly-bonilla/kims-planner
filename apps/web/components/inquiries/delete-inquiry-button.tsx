"use client";

import { useState } from "react";
import type { InquiryStatus } from "@kims-planner/core";
import { deleteInquiry } from "@/app/(app)/app/events/[eventId]/inquiries/actions";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";

const DESCRIPTION = {
  unsent: "Its notes, questions and photos will be deleted. Your saved vendors stay in My vendors.",
  sent: "Its email, photos and every conversation with its vendors will be deleted. This can't be undone. Emails already sent can't be taken back, and if a vendor replies later you won't get it. Your saved vendors stay in My vendors.",
};

/** Delete a draft, or an inquiry at any later stage, after confirming. */
export function DeleteInquiryButton({ eventId, inquiryId, status }: { eventId: string; inquiryId: string; status: InquiryStatus }) {
  const label = status === "draft" ? "Delete draft" : "Delete inquiry";
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        {label}
      </Button>
      <ConfirmDeleteDialog
        open={open}
        title={status === "draft" ? "Delete this draft?" : "Delete this inquiry?"}
        description={DESCRIPTION[status === "draft" || status === "approved" ? "unsent" : "sent"]}
        confirmLabel={label}
        onConfirm={() => deleteInquiry(eventId, inquiryId)}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
