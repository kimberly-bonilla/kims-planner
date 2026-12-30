"use client";

import { useState } from "react";
import { deleteConversation } from "@/app/(app)/app/events/[eventId]/hub/actions";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";

export function DeleteConversationButton({ eventId, conversationId, vendorName }: { eventId: string; conversationId: string; vendorName: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        Delete conversation
      </Button>
      <ConfirmDeleteDialog
        open={open}
        title="Delete this conversation?"
        description={`Your messages with ${vendorName} and any files they sent will be deleted. This can't be undone. The inquiry stays, and if they reply again, the new message will show here.`}
        confirmLabel="Delete conversation"
        onConfirm={() => deleteConversation(eventId, conversationId)}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
