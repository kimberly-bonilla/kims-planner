"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { EMAIL_BODY_MAX_LENGTH, EMAIL_SUBJECT_MAX_LENGTH } from "@kims-planner/core";
import {
  approveInquiry,
  draftInquiryEmail,
  saveEmailDraft,
  type EmailResult,
} from "@/app/(app)/app/events/[eventId]/inquiries/actions";
import { Field, FormMessage, TextareaField } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

const AUTOSAVE_MS = 1200;

type Email = { subject: string; body: string };

/**
 * Builder steps 2 and 3 (OUT-4, OUT-5): the AI writes the email, the user
 * edits it (saved as they type) and approves it. Errors keep everything the
 * user wrote and offer "Try again".
 */
export function EmailDraftEditor({
  eventId,
  inquiryId,
  draft,
  vendorNames,
  aiAvailable,
}: {
  eventId: string;
  inquiryId: string;
  draft: Email | null;
  vendorNames: string[];
  aiAvailable: boolean;
}) {
  const router = useRouter();
  const [email, setEmail] = useState<Email | null>(draft ?? (aiAvailable ? null : { subject: "", body: "" }));
  const [writing, startWriting] = useTransition();
  const [saving, startSaving] = useTransition();
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [aiError, setAiError] = useState<Extract<EmailResult, { ok: false }> | null>(aiAvailable ? null : { ok: false, code: "ai_not_configured", message: "" });
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [approving, setApproving] = useState(false);
  const latest = useRef(email);
  latest.current = email;

  const save = () => {
    const current = latest.current;
    if (!current) return;
    setDirty(false);
    startSaving(async () => {
      const result = await saveEmailDraft(eventId, inquiryId, current.subject, current.body);
      setSaved(result.ok);
      setSaveError(result.ok ? null : result.message);
    });
  };

  // Autosave a moment after the last change.
  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(save, AUTOSAVE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- save reads the latest email itself
  }, [email, dirty]);

  // Don't lose unsaved edits when closing the tab.
  useEffect(() => {
    if (!dirty && !saving) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saving]);

  const write = () => {
    setConfirmRegenerate(false);
    setAiError(null);
    startWriting(async () => {
      const result = await draftInquiryEmail(eventId, inquiryId);
      if (result.ok) {
        setDirty(false);
        setEmail({ subject: result.subject, body: result.body });
        setSaved(true);
      } else {
        // Whatever the user had stays on screen.
        setAiError(result);
      }
    });
  };

  const change = (key: keyof Email, value: string) => {
    setEmail((e) => ({ subject: "", body: "", ...e, [key]: value }));
    setDirty(true);
    setSaved(false);
  };

  const notice = aiError && aiError.code !== "ai_not_configured" ? aiError : null;
  const status = writing ? "Writing your email…" : saving ? "Saving…" : dirty ? "Unsaved changes" : saved ? "All changes saved" : "";

  return (
    <section aria-labelledby="email-heading" className="flex flex-col gap-4 rounded-lg border border-rosy/40 bg-white p-5 shadow-sm">
      <div className="flex flex-col gap-1">
        <h2 id="email-heading" className="font-serif text-xl text-plum">
          Your email
        </h2>
        <p className="text-sm text-cloak">
          {aiAvailable
            ? "We'll write one email from your details, notes and questions. Read it, change anything, then approve it."
            : "Write the email your vendors will get, then approve it."}
        </p>
      </div>

      {notice &&
        (notice.code === "ai_limit" ? (
          <p role="status" data-testid="ai-limit" className="rounded-md bg-chablis p-3 text-sm text-plum">
            {notice.message}
          </p>
        ) : (
          <div role="alert" className="flex flex-col gap-3 rounded-md border border-rosy bg-ivory p-3 text-sm text-plum sm:flex-row sm:items-center sm:justify-between">
            <p>{notice.message}</p>
            {notice.code === "ai_failed" && (
              <Button type="button" variant="outline" onClick={write} disabled={writing}>
                Try again
              </Button>
            )}
          </div>
        ))}

      {email === null ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Button type="button" onClick={write} disabled={writing}>
            {writing ? "Writing your email…" : "Write my email"}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setEmail({ subject: "", body: "" })} disabled={writing}>
            I&rsquo;ll write it myself
          </Button>
        </div>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
          noValidate
          aria-busy={writing}
        >
          <Field
            label="Subject"
            name="subject"
            value={email.subject}
            onChange={(e) => change("subject", e.target.value)}
            maxLength={EMAIL_SUBJECT_MAX_LENGTH}
            disabled={writing}
          />
          <TextareaField
            label="Message"
            name="body"
            rows={14}
            value={email.body}
            onChange={(e) => change("body", e.target.value)}
            maxLength={EMAIL_BODY_MAX_LENGTH}
            disabled={writing}
          />
          {saveError && <FormMessage tone="error">{saveError}</FormMessage>}
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <Button type="button" onClick={() => setApproving(true)} disabled={writing || saving}>
              Approve email
            </Button>
            {aiAvailable && (
              <Button
                type="button"
                variant="outline"
                disabled={writing}
                onClick={() => (email.subject.trim() || email.body.trim() ? setConfirmRegenerate(true) : write())}
              >
                {writing ? "Writing your email…" : email.body.trim() ? "Write a new version" : "Write my email"}
              </Button>
            )}
            <Button type="submit" variant="ghost" disabled={writing || saving || !dirty}>
              Save
            </Button>
            <p role="status" data-testid="email-save-status" className="text-sm text-cloak sm:ml-auto">
              {status}
            </p>
          </div>
        </form>
      )}

      <Dialog
        open={confirmRegenerate}
        onClose={() => setConfirmRegenerate(false)}
        title="Write a new version?"
        description="The new email replaces this one, including your changes. You have a daily limit of AI drafts."
      >
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => setConfirmRegenerate(false)} data-autofocus>
            Keep this one
          </Button>
          <Button type="button" onClick={write}>
            Write a new version
          </Button>
        </div>
      </Dialog>

      {email && (
        <ApproveDialog
          open={approving}
          onClose={() => setApproving(false)}
          vendorNames={vendorNames}
          onApprove={async () => {
            const result = await approveInquiry(eventId, inquiryId, email.subject, email.body);
            if (result.ok) {
              setDirty(false);
              router.refresh();
            }
            return result;
          }}
        />
      )}
    </section>
  );
}

function ApproveDialog({
  open,
  onClose,
  vendorNames,
  onApprove,
}: {
  open: boolean;
  onClose: () => void;
  vendorNames: string[];
  onApprove: () => Promise<{ ok: true } | { ok: false; message: string }>;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const count = vendorNames.length;
  const close = () => {
    setError(null);
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Approve this email?"
      description={`It will go to ${count} ${count === 1 ? "vendor" : "vendors"}, each in their own email. After approving, the email can't be changed.`}
    >
      <ul className="flex flex-col gap-1 text-sm text-plum" aria-label="Vendors">
        {vendorNames.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={close} disabled={pending} data-autofocus>
          Keep editing
        </Button>
        <Button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await onApprove();
              if (result.ok) close();
              else setError(result.message);
            })
          }
        >
          {pending ? "Approving…" : "Approve email"}
        </Button>
      </div>
    </Dialog>
  );
}
