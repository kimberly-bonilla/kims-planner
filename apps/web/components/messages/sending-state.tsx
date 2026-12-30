"use client";

import { useState, useTransition } from "react";
import { retryHubReply } from "@/app/(app)/app/events/[eventId]/hub/reply-actions";
import { Button } from "@/components/ui/button";
import type { Delivery } from "@/lib/messages";

/** Under a reply that hasn't gone yet: on its way, or failed with Retry. */
export function SendingState({ eventId, messageId, delivery, canRetry }: { eventId: string; messageId: string; delivery: Delivery; canRetry: boolean }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (delivery === "sent") return null;

  return (
    <div className="mt-3 flex flex-col items-start gap-2 text-sm">
      <p className="font-medium" data-testid="delivery">
        {pending || (delivery === "sending" && !canRetry) ? "Sending…" : "Not sent"}
      </p>
      {canRetry && (
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              try {
                const result = await retryHubReply(eventId, messageId);
                if (!result.ok) setError(result.message);
              } catch {
                setError("We couldn't reach the app. Check your connection and try again.");
              }
            })
          }
        >
          {pending ? "Sending…" : "Retry"}
        </Button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
