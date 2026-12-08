"use client";

import Link from "next/link";
import { useActionState, useId } from "react";
import { VENDOR_CATEGORIES, type VendorFormValues } from "@kims-planner/core";
import type { VendorFormState } from "@/app/(app)/app/admin/vendors/actions";
import { Field, FormMessage, SelectField, TextareaField } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";

/** Add/edit a vendor profile (VND-4). The fields match the public profile (VND-2). */
export function VendorForm({
  mode,
  action,
  initialValues,
  onDelete,
}: {
  mode: "add" | "edit";
  action: (prev: VendorFormState, formData: FormData) => Promise<VendorFormState>;
  initialValues: VendorFormValues;
  /** Edit mode only: opens the delete confirmation. */
  onDelete?: () => void;
}) {
  const [state, formAction] = useActionState(action, { status: "idle" } as VendorFormState);
  // After a successful save the server sends no values back: keep what's on screen.
  const values = state.values ?? initialValues;
  const fe = state.fieldErrors ?? {};
  const publishedId = useId();

  return (
    <form key={JSON.stringify(state)} action={formAction} noValidate className="flex flex-col gap-5">
      {state.status === "error" && state.message && <FormMessage tone="error">{state.message}</FormMessage>}
      {state.status === "saved" && state.message && <FormMessage tone="success">{state.message}</FormMessage>}

      <Field
        name="businessName"
        label="Business name"
        required
        maxLength={120}
        autoComplete="off"
        defaultValue={values.businessName}
        error={fe.businessName}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField name="category" label="Category" required defaultValue={values.category} error={fe.category}>
          <option value="" disabled>
            Choose a category
          </option>
          {VENDOR_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </SelectField>
        <Field name="city" label="City" required maxLength={80} autoComplete="off" defaultValue={values.city} error={fe.city} />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          name="contactEmail"
          label="Contact email"
          optional
          type="email"
          inputMode="email"
          autoComplete="off"
          maxLength={254}
          hint="Inquiries go here once AI outreach arrives."
          defaultValue={values.contactEmail}
          error={fe.contactEmail}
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
      <Field
        name="website"
        label="Website"
        optional
        inputMode="url"
        autoComplete="off"
        maxLength={300}
        hint="For example sweetlayers.com. We add https:// for you."
        defaultValue={values.website}
        error={fe.website}
      />
      <TextareaField
        name="description"
        label="Description"
        optional
        rows={5}
        maxLength={2000}
        hint="Shown on the vendor's card (first 3 lines) and in full on their profile."
        defaultValue={values.description}
        error={fe.description}
      />

      <div className="flex items-start gap-3 rounded-md border border-rosy/40 bg-white p-4">
        <input
          id={publishedId}
          type="checkbox"
          name="isPublished"
          defaultChecked={values.isPublished}
          aria-describedby={`${publishedId}-hint`}
          className="mt-0.5 size-5 shrink-0 accent-plum"
        />
        <div className="flex flex-col gap-0.5">
          <label htmlFor={publishedId} className="text-sm font-medium text-plum">
            Published
          </label>
          <p id={`${publishedId}-hint`} className="text-xs text-cloak">
            Published vendors appear in the directory. Untick to hide this profile without deleting it.
          </p>
        </div>
      </div>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
        {onDelete && (
          <Button type="button" variant="ghost" onClick={onDelete} className="underline underline-offset-4 sm:mr-auto">
            Delete vendor
          </Button>
        )}
        <Button asChild variant="outline">
          <Link href="/app/admin/vendors">{mode === "add" ? "Cancel" : "Back to all vendors"}</Link>
        </Button>
        <SubmitButton pendingText="Saving…">{mode === "add" ? "Add vendor" : "Save changes"}</SubmitButton>
      </div>
    </form>
  );
}
