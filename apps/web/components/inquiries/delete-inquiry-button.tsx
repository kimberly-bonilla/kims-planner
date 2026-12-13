"use client";

import { useState } from "react";
import { deleteDraftInquiry } from "@/app/(app)/app/events/[eventId]/inquiries/actions";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";

export function DeleteInquiryButton({ eventId, inquiryId }: { eventId: string; inquiryId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        Delete draft
      </Button>
      <ConfirmDeleteDialog
        open={open}
        title="Delete this draft?"
        description="Its notes, questions and photos will be deleted. Your saved vendors stay in My vendors."
        confirmLabel="Delete draft"
        onConfirm={() => deleteDraftInquiry(eventId, inquiryId)}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
