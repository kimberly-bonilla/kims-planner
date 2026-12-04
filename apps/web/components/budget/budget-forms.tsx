"use client";

import { useActionState, useEffect } from "react";
import type { Currency } from "@kims-planner/core";
import type { CategoryFormValues, ExpenseFormValues } from "@/app/(app)/app/events/[eventId]/budget/actions";
import { Field, FormMessage } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import type { FormState } from "@/lib/form-state";

const PREFIX: Record<Currency, string> = { cad: "CA$", usd: "US$" };
const CURRENCY_NAME: Record<Currency, string> = { cad: "Canadian dollars", usd: "US dollars" };

function useSavedCallback<V>(state: FormState<V>, onSaved: (message: string) => void) {
  useEffect(() => {
    if (state.status === "saved") onSaved(state.message ?? "Saved.");
  }, [state, onSaved]);
}

function Actions({
  onCancel,
  submitLabel,
  onDelete,
  deleteLabel,
}: {
  onCancel: () => void;
  submitLabel: string;
  onDelete?: () => void;
  deleteLabel?: string;
}) {
  return (
    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
      {onDelete && (
        <Button type="button" variant="ghost" onClick={onDelete} className="underline underline-offset-4 sm:mr-auto">
          {deleteLabel}
        </Button>
      )}
      <Button type="button" variant="outline" onClick={onCancel}>
        Cancel
      </Button>
      <SubmitButton pendingText="Saving…">{submitLabel}</SubmitButton>
    </div>
  );
}

/** Add or rename a budget category (BUD-1). */
export function CategoryForm({
  action,
  initialValues,
  submitLabel,
  onCancel,
  onSaved,
}: {
  action: (prev: FormState<CategoryFormValues>, formData: FormData) => Promise<FormState<CategoryFormValues>>;
  initialValues: CategoryFormValues;
  submitLabel: string;
  onCancel: () => void;
  onSaved: (message: string) => void;
}) {
  const [state, formAction] = useActionState(action, { status: "idle" } as FormState<CategoryFormValues>);
  useSavedCallback(state, onSaved);
  const values = state.values ?? initialValues;

  return (
    <form key={JSON.stringify(state)} action={formAction} noValidate className="flex flex-col gap-4">
      {state.status === "error" && state.message && <FormMessage tone="error">{state.message}</FormMessage>}
      <Field
        name="name"
        label="Category name"
        placeholder="e.g. Decor"
        required
        maxLength={60}
        autoComplete="off"
        defaultValue={values.name}
        error={state.fieldErrors?.name}
      />
      <Actions onCancel={onCancel} submitLabel={submitLabel} />
    </form>
  );
}

/** Add or edit an expense with estimated and actual cost (BUD-2, BUD-3). */
export function ExpenseForm({
  action,
  initialValues,
  currency,
  submitLabel,
  onCancel,
  onSaved,
  onDelete,
}: {
  action: (prev: FormState<ExpenseFormValues>, formData: FormData) => Promise<FormState<ExpenseFormValues>>;
  initialValues: ExpenseFormValues;
  currency: Currency;
  submitLabel: string;
  onCancel: () => void;
  onSaved: (message: string) => void;
  onDelete?: () => void;
}) {
  const [state, formAction] = useActionState(action, { status: "idle" } as FormState<ExpenseFormValues>);
  useSavedCallback(state, onSaved);
  const values = state.values ?? initialValues;
  const fe = state.fieldErrors ?? {};
  const hint = `In ${CURRENCY_NAME[currency]}. Leave blank if you don't know yet.`;

  return (
    <form key={JSON.stringify(state)} action={formAction} noValidate className="flex flex-col gap-4">
      {state.status === "error" && state.message && <FormMessage tone="error">{state.message}</FormMessage>}
      <Field
        name="description"
        label="Description"
        placeholder="e.g. Venue deposit"
        required
        maxLength={120}
        autoComplete="off"
        defaultValue={values.description}
        error={fe.description}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          name="estimatedCost"
          label="Estimated cost"
          optional
          prefix={PREFIX[currency]}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          hint={hint}
          defaultValue={values.estimatedCost}
          error={fe.estimatedCost}
        />
        <Field
          name="actualCost"
          label="Actual cost"
          optional
          prefix={PREFIX[currency]}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          hint={hint}
          defaultValue={values.actualCost}
          error={fe.actualCost}
        />
      </div>
      <Actions onCancel={onCancel} submitLabel={submitLabel} onDelete={onDelete} deleteLabel="Delete expense" />
    </form>
  );
}
