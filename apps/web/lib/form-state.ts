import type { FieldErrors } from "@kims-planner/core";

/** What a form's Server Action returns to useActionState. */
export type FormState<V> = {
  status: "idle" | "error" | "saved";
  message?: string;
  fieldErrors?: FieldErrors<V>;
  /** Echoed back so the form keeps what the user typed. */
  values?: V;
};

/** Result of a one-shot action (delete, toggle) called from a button. */
export type SimpleResult = { ok: true; message?: string } | { ok: false; message: string };
