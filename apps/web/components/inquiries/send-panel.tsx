"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { sendStatusLabel, type InquiryStatus } from "@kims-planner/core";
import { retryVendorSend, sendInquiry } from "@/app/(app)/app/events/[eventId]/inquiries/actions";
import { FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import type { InquiryVendor } from "@/lib/inquiries";
import { cn } from "@/lib/utils";

/**
 * Send the approved inquiry to every vendor and follow each one (OUT-6):
 * Sent, or Failed with Retry. Every button is disabled while a send runs,
 * and the database claims each vendor once, so nothing is sent twice.
 */
export function SendPanel({
  eventId,
  inquiryId,
  status,
  vendors,
  sendingAvailable,
}: {
  eventId: string;
  inquiryId: string;
  status: InquiryStatus;
  vendors: InquiryVendor[];
  sendingAvailable: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message?: string } | null>(null);
  const unsent = vendors.filter((v) => v.sendStatus === "pending");
  const canSend = status === "approved" && unsent.length > 0;

  const run = (action: () => Promise<{ ok: boolean; message?: string }>) =>
    startTransition(async () => {
      setResult(null);
      const r = await action();
      setResult(r);
      setConfirming(false);
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-4">
      {!sendingAvailable && status === "approved" && (
        <p className="rounded-md bg-chablis p-3 text-sm text-plum">Sending from the app is coming soon. Your approved email is saved until then.</p>
      )}
      {sendingAvailable && canSend && (
        <Button type="button" className="self-start" onClick={() => setConfirming(true)} disabled={pending}>
          {pending ? "Sending…" : `Send to ${unsent.length} ${unsent.length === 1 ? "vendor" : "vendors"}`}
        </Button>
      )}
      {result?.message && (
        <div data-testid="send-result">
          <FormMessage tone={result.ok ? "success" : "error"}>{result.message}</FormMessage>
        </div>
      )}

      <ul className="flex flex-col divide-y divide-rosy/30 rounded-md border border-rosy/40" aria-label="Sending to">
        {vendors.map((v) => (
          <li key={v.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="flex flex-col">
              <span className="font-medium text-plum">{v.name}</span>
              {v.sendStatus === "failed" && v.error && <span className="text-sm text-cloak">{v.error}</span>}
            </span>
            <span className="flex items-center gap-3">
              <span
                className={cn(
                  "rounded-full px-3 py-1 text-sm",
                  v.sendStatus === "sent" ? "bg-sage/30 text-plum" : v.sendStatus === "failed" ? "bg-rosewater/35 text-plum" : "bg-chablis text-plum",
                )}
              >
                {sendStatusLabel(v.sendStatus)}
              </span>
              {sendingAvailable && v.sendStatus === "failed" && (
                <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => run(() => retryVendorSend(eventId, inquiryId, v.id))}>
                  Retry<span className="sr-only"> {v.name}</span>
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>

      <Dialog
        open={confirming}
        onClose={() => !pending && setConfirming(false)}
        title={`Send to ${unsent.length} ${unsent.length === 1 ? "vendor" : "vendors"}?`}
        description="Each vendor gets their own email from you, with your photos. Their replies come back to you."
      >
        <ul className="flex flex-col gap-1 text-sm text-plum" aria-label="Vendors">
          {unsent.map((v) => (
            <li key={v.id}>{v.name}</li>
          ))}
        </ul>
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => setConfirming(false)} disabled={pending} data-autofocus>
            Not yet
          </Button>
          <Button type="button" disabled={pending} onClick={() => run(() => sendInquiry(eventId, inquiryId))}>
            {pending ? "Sending…" : "Send now"}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
