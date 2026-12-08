"use client";

import { useActionState, useEffect } from "react";
import type { TaskFormState, TaskFormValues } from "@/app/(app)/app/events/[eventId]/checklist/actions";
import { Field, FormMessage } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Add a task (top of the checklist) or edit one in place (CHK-3): a title and
 * an optional due date. Leaving the date empty clears it.
 */
export function TaskForm({
  mode,
  action,
  initialValues,
  onSaved,
  onCancel,
  onDelete,
}: {
  mode: "add" | "edit";
  action: (prev: TaskFormState, formData: FormData) => Promise<TaskFormState>;
  initialValues: TaskFormValues;
  onSaved: (message: string) => void;
  /** Edit mode only. */
  onCancel?: () => void;
  /** Edit mode only: opens the delete confirmation. */
  onDelete?: () => void;
}) {
  const [state, formAction] = useActionState(action, { status: "idle" } as TaskFormState);
  // After a successful add the form starts empty again; after an error it keeps what was typed.
  const values = state.status === "error" && state.values ? state.values : initialValues;
  const fe = state.fieldErrors ?? {};

  useEffect(() => {
    if (state.status === "saved") onSaved(state.message ?? "Saved.");
  }, [state, onSaved]);

  return (
    <form key={JSON.stringify(state)} action={formAction} noValidate className="flex flex-col gap-3">
      {state.status === "error" && state.message && <FormMessage tone="error">{state.message}</FormMessage>}

      <div className={cn("grid gap-3", mode === "add" && "sm:grid-cols-[1fr_11rem_auto] sm:items-start")}>
        <Field
          name="title"
          label={mode === "add" ? "New task" : "Task"}
          required
          maxLength={200}
          autoComplete="off"
          placeholder={mode === "add" ? "e.g. Book a tasting with the caterer" : undefined}
          defaultValue={values.title}
          error={fe.title}
          autoFocus={mode === "edit"}
        />
        <Field name="dueDate" label="Due date" optional type="date" defaultValue={values.dueDate} error={fe.dueDate} />
        {mode === "add" && (
          // Lines the button up with the inputs, under the labels, on wider screens.
          <div className="sm:pt-[1.625rem]">
            <SubmitButton className="w-full sm:w-auto" pendingText="Adding…">
              Add task
            </SubmitButton>
          </div>
        )}
      </div>

      {mode === "edit" && (
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Button type="button" variant="ghost" onClick={onDelete} className="sm:-ml-3">
            Delete task
          </Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
            <SubmitButton pendingText="Saving…">Save task</SubmitButton>
          </div>
        </div>
      )}
    </form>
  );
}
