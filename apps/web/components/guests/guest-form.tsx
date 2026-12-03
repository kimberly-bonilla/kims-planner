"use client";

import { useActionState, useEffect } from "react";
import { RSVP_STATUSES, rsvpLabel } from "@kims-planner/core";
import type { GuestFormState, GuestFormValues } from "@/app/(app)/app/events/[eventId]/guests/actions";
import { Field, FormMessage, SelectField, TextareaField } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";

/** Add/edit guest form (GST-1, GST-2: name, email, phone, RSVP status, notes). */
export function GuestForm({
  mode,
  action,
  initialValues,
  onCancel,
  onSaved,
  onDelete,
}: {
  mode: "add" | "edit";
  action: (prev: GuestFormState, formData: FormData) => Promise<GuestFormState>;
  initialValues: GuestFormValues;
  onCancel: () => void;
  onSaved: (message: string) => void;
  /** Edit mode only: opens the delete confirmation. */
  onDelete?: () => void;
}) {
  const [state, formAction] = useActionState(action, { status: "idle" } as GuestFormState);
  const values = state.values ?? initialValues;
  const fe = state.fieldErrors ?? {};

  useEffect(() => {
    if (state.status === "saved") onSaved(state.message ?? "Saved.");
  }, [state, onSaved]);

  return (
    <form key={JSON.stringify(state)} action={formAction} noValidate className="flex flex-col gap-4">
      {state.status === "error" && state.message && <FormMessage tone="error">{state.message}</FormMessage>}

      <Field name="name" label="Name" required maxLength={100} autoComplete="off" defaultValue={values.name} error={fe.name} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          name="email"
          label="Email"
          optional
          type="email"
          inputMode="email"
          autoComplete="off"
          maxLength={254}
          defaultValue={values.email}
          error={fe.email}
        />
        <Field
          name="phone"
          label="Phone"
          optional
          type="tel"
          inputMode="tel"
          autoComplete="off"
          maxLength={40}
          defaultValue={values.phone}
          error={fe.phone}
        />
      </div>
      <SelectField name="rsvpStatus" label="RSVP" defaultValue={values.rsvpStatus || "pending"} error={fe.rsvpStatus}>
        {RSVP_STATUSES.map((s) => (
          <option key={s} value={s}>
            {rsvpLabel(s)}
          </option>
        ))}
      </SelectField>
      <TextareaField
        name="notes"
        label="Notes"
        optional
        maxLength={1000}
        placeholder="e.g. Vegetarian, bringing a plus-one"
        defaultValue={values.notes}
        error={fe.notes}
      />

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
        {onDelete && (
          <Button type="button" variant="ghost" onClick={onDelete} className="underline underline-offset-4 sm:mr-auto">
            Delete guest
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <SubmitButton pendingText="Saving…">{mode === "add" ? "Add guest" : "Save guest"}</SubmitButton>
      </div>
    </form>
  );
}
