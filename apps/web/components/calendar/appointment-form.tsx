"use client";

import { useActionState, useEffect } from "react";
import { APPOINTMENT_KINDS, appointmentKindLabel } from "@kims-planner/core";
import type { AppointmentFormState, AppointmentFormValues } from "@/app/(app)/app/events/[eventId]/calendar/actions";
import { Field, FormMessage, SelectField, TextareaField } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";

export type VendorOption = { id: string; name: string };

/** The viewer's time zone, e.g. "America/Toronto" (saved so reminders know the exact moment). */
function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
  } catch {
    return "UTC";
  }
}

/**
 * Add/edit appointment (CAL-3): title, type, date, optional time (empty =
 * all day), optional saved vendor and notes. Rendered only inside a dialog,
 * so it always runs in the browser and can read the time zone.
 */
export function AppointmentForm({
  mode,
  action,
  initialValues,
  vendors,
  onCancel,
  onSaved,
  onDelete,
}: {
  mode: "add" | "edit";
  action: (prev: AppointmentFormState, formData: FormData) => Promise<AppointmentFormState>;
  initialValues: Omit<AppointmentFormValues, "timeZone">;
  vendors: VendorOption[];
  onCancel: () => void;
  onSaved: (message: string) => void;
  /** Edit mode only: opens the delete confirmation. */
  onDelete?: () => void;
}) {
  const [state, formAction] = useActionState(action, { status: "idle" } as AppointmentFormState);
  const values = state.values ?? { ...initialValues, timeZone: "" };
  const fe = state.fieldErrors ?? {};

  useEffect(() => {
    if (state.status === "saved") onSaved(state.message ?? "Saved.");
  }, [state, onSaved]);

  return (
    <form key={JSON.stringify(state)} action={formAction} noValidate className="flex flex-col gap-4">
      {state.status === "error" && state.message && <FormMessage tone="error">{state.message}</FormMessage>}
      <input type="hidden" name="timeZone" value={browserTimeZone()} />

      <Field name="title" label="Title" required maxLength={120} autoComplete="off" defaultValue={values.title} error={fe.title} />
      <SelectField name="kind" label="Type" defaultValue={values.kind || "appointment"} error={fe.kind}>
        {APPOINTMENT_KINDS.map((k) => (
          <option key={k} value={k}>
            {appointmentKindLabel(k)}
          </option>
        ))}
      </SelectField>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="date" label="Date" type="date" required defaultValue={values.date} error={fe.date} />
        <Field
          name="time"
          label="Time"
          optional
          type="time"
          hint="Leave empty for all day."
          defaultValue={values.time}
          error={fe.time}
        />
      </div>
      {vendors.length > 0 && (
        <SelectField name="savedVendorId" label="Vendor" optional defaultValue={values.savedVendorId} error={fe.savedVendorId}>
          <option value="">No vendor</option>
          {vendors.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </SelectField>
      )}
      <TextareaField
        name="notes"
        label="Notes"
        optional
        maxLength={1000}
        placeholder="e.g. Bring the mood board and swatches"
        defaultValue={values.notes}
        error={fe.notes}
      />

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
        {onDelete && (
          <Button type="button" variant="ghost" onClick={onDelete} className="underline underline-offset-4 sm:mr-auto">
            Delete appointment
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <SubmitButton pendingText="Saving…">{mode === "add" ? "Add appointment" : "Save appointment"}</SubmitButton>
      </div>
    </form>
  );
}
