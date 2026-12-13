"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { INQUIRY_MAX_QUESTIONS, INQUIRY_NOTES_MAX_LENGTH, INQUIRY_QUESTION_MAX_LENGTH, type InquiryDetails } from "@kims-planner/core";
import { saveInquiryDraft, type DraftValues } from "@/app/(app)/app/events/[eventId]/inquiries/actions";
import { Field, FormMessage, TextareaField } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { FormState } from "@/lib/form-state";

const AUTOSAVE_MS = 1200;

type Values = Omit<DraftValues, "questions"> & { questions: string[] };

/**
 * The builder's details, notes and questions (OUT-2). Saves itself a moment
 * after each change; the Save button (and, without JavaScript, the form
 * itself) saves too. Leaving and coming back shows the saved draft.
 */
export function InquiryForm({
  eventId,
  inquiryId,
  details,
  notes,
  questions,
}: {
  eventId: string;
  inquiryId: string;
  details: InquiryDetails;
  notes: string;
  questions: string[];
}) {
  const [values, setValues] = useState<Values>({
    eventType: details.eventType,
    eventDate: details.eventDate ?? "",
    city: details.city ?? "",
    venue: details.venue ?? "",
    guestCount: details.guestCount === null ? "" : String(details.guestCount),
    budget: details.budget ?? "",
    notes,
    questions: questions.length > 0 ? questions : [""],
  });
  // Without JavaScript the form posts here; with it, onSubmit saves directly.
  const [noJsState, formAction] = useActionState<FormState<DraftValues>, FormData>(saveInquiryDraft, { status: "idle" });
  const [state, setState] = useState<FormState<DraftValues>>({ status: "idle" });
  const [saving, startSaving] = useTransition();
  const [dirty, setDirty] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const shown = state.status === "idle" ? noJsState : state;
  const errors = shown.fieldErrors ?? {};

  const save = () => {
    const form = formRef.current;
    if (!form) return;
    const data = new FormData(form);
    setDirty(false);
    startSaving(async () => setState(await saveInquiryDraft(state, data)));
  };

  // Autosave a moment after the last change.
  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(save, AUTOSAVE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- save reads the form itself
  }, [values, dirty]);

  // Don't lose unsaved changes when closing the tab.
  useEffect(() => {
    if (!dirty && !saving) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saving]);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setDirty(true);
  };
  const setQuestion = (i: number, text: string) => set("questions", values.questions.map((q, j) => (j === i ? text : q)));
  const removeQuestion = (i: number) => {
    const next = values.questions.filter((_, j) => j !== i);
    set("questions", next.length > 0 ? next : [""]);
  };

  const status = saving ? "Saving…" : dirty ? "Unsaved changes" : shown.status === "saved" ? "All changes saved" : "";

  return (
    <form
      ref={formRef}
      action={formAction}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      className="flex flex-col gap-6"
      noValidate
    >
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="inquiryId" value={inquiryId} />

      <fieldset className="flex flex-col gap-4 rounded-lg border border-rosy/40 bg-white p-5 shadow-sm">
        <legend className="px-1 font-serif text-xl text-plum">Your event</legend>
        <p className="text-sm text-cloak">Filled in from your event. Change anything you&rsquo;d like these vendors to see.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type of event" name="eventType" value={values.eventType} onChange={(e) => set("eventType", e.target.value)} error={errors.eventType} maxLength={80} required />
          <Field label="Date" name="eventDate" type="date" value={values.eventDate} onChange={(e) => set("eventDate", e.target.value)} error={errors.eventDate} optional />
          <Field label="City" name="city" value={values.city} onChange={(e) => set("city", e.target.value)} error={errors.city} maxLength={100} optional />
          <Field label="Venue" name="venue" value={values.venue} onChange={(e) => set("venue", e.target.value)} error={errors.venue} maxLength={150} optional />
          <Field
            label="Number of guests"
            name="guestCount"
            inputMode="numeric"
            value={values.guestCount}
            onChange={(e) => set("guestCount", e.target.value)}
            error={errors.guestCount}
            hint="Everyone on your guest list who hasn't declined."
            optional
          />
          <Field
            label="Budget for this"
            name="budget"
            value={values.budget}
            onChange={(e) => set("budget", e.target.value)}
            error={errors.budget}
            maxLength={60}
            hint="From your budget. You can write a range, or leave it blank."
            optional
          />
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-4 rounded-lg border border-rosy/40 bg-white p-5 shadow-sm">
        <legend className="px-1 font-serif text-xl text-plum">What you&rsquo;re looking for</legend>
        <TextareaField
          label="Notes for the vendors"
          name="notes"
          rows={5}
          value={values.notes}
          onChange={(e) => set("notes", e.target.value)}
          error={errors.notes}
          maxLength={INQUIRY_NOTES_MAX_LENGTH}
          hint="Style, colours, must-haves, anything they should know."
          optional
        />
      </fieldset>

      <fieldset className="flex flex-col gap-3 rounded-lg border border-rosy/40 bg-white p-5 shadow-sm" data-testid="questions-editor">
        <legend className="px-1 font-serif text-xl text-plum">Questions to ask</legend>
        <p className="text-sm text-cloak">We started you off with common ones. Edit, remove or add your own (up to {INQUIRY_MAX_QUESTIONS}).</p>
        <ol className="flex flex-col gap-2">
          {values.questions.map((q, i) => (
            <li key={i} className="flex items-center gap-2">
              <Input
                name="question"
                aria-label={`Question ${i + 1}`}
                value={q}
                maxLength={INQUIRY_QUESTION_MAX_LENGTH}
                onChange={(e) => setQuestion(i, e.target.value)}
              />
              <Button type="button" variant="ghost" size="sm" className="h-11 shrink-0" onClick={() => removeQuestion(i)} aria-label={`Remove question ${i + 1}`}>
                Remove
              </Button>
            </li>
          ))}
        </ol>
        {errors.questions && <p className="text-sm font-medium text-plum">{errors.questions}</p>}
        <Button
          type="button"
          variant="outline"
          className="self-start"
          disabled={values.questions.length >= INQUIRY_MAX_QUESTIONS}
          onClick={() => set("questions", [...values.questions, ""])}
        >
          Add a question
        </Button>
      </fieldset>

      {shown.status === "error" && shown.message && <FormMessage tone="error">{shown.message}</FormMessage>}
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" disabled={saving}>
          Save draft
        </Button>
        <p role="status" aria-live="polite" className="text-sm text-plum" data-testid="save-status">
          {status}
        </p>
      </div>
    </form>
  );
}
