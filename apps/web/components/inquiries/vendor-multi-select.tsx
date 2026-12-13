"use client";

import { useActionState, useState } from "react";
import { INQUIRY_MAX_VENDORS, midSentence, vendorCategoryLabel } from "@kims-planner/core";
import { createInquiry } from "@/app/(app)/app/events/[eventId]/inquiries/actions";
import { FormMessage } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import type { FormState } from "@/lib/form-state";
import type { ContactableGroup } from "@/lib/inquiries";

/**
 * Choose saved vendors to contact (OUT-1). Each category is its own form, so
 * an inquiry can only ever go to one category.
 */
export function VendorMultiSelect({ eventId, groups, initialCategory }: { eventId: string; groups: ContactableGroup[]; initialCategory?: string }) {
  return (
    <div className="flex flex-col gap-4">
      {groups.map((group) => (
        <CategoryForm key={group.category} eventId={eventId} group={group} open={group.category === initialCategory || groups.length === 1} />
      ))}
    </div>
  );
}

function CategoryForm({ eventId, group, open }: { eventId: string; group: ContactableGroup; open: boolean }) {
  const [state, formAction] = useActionState<FormState<{ vendors: string }>, FormData>(createInquiry, { status: "idle" });
  const contactable = group.vendors.filter((v) => v.contactable);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(open ? contactable.map((v) => v.id) : []));
  const plural = midSentence(vendorCategoryLabel(group.category));
  const singular = midSentence(vendorCategoryLabel(group.category, "singular"));
  const tooMany = chosen.size > INQUIRY_MAX_VENDORS;

  const toggle = (id: string, on: boolean) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <form action={formAction} className="rounded-lg border border-rosy/40 bg-white p-5 shadow-sm" data-testid={`contact-${group.category}`}>
      <input type="hidden" name="eventId" value={eventId} />
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 font-serif text-xl text-plum">{group.label}</legend>
        {group.vendors.map((v) => (
          <label key={v.id} className="flex min-h-11 items-center gap-3 text-sm text-plum">
            <input
              type="checkbox"
              name="savedVendorId"
              value={v.id}
              disabled={!v.contactable}
              checked={chosen.has(v.id)}
              onChange={(e) => toggle(v.id, e.target.checked)}
              className="size-5 accent-plum"
            />
            <span>
              <span className="font-medium">{v.name}</span> <span className="text-cloak">· {v.city}</span>
              {!v.contactable && <span className="block text-xs text-cloak">No email address listed, so they can&rsquo;t be contacted from the app.</span>}
            </span>
          </label>
        ))}
      </fieldset>
      {state.status === "error" && state.message && (
        <div className="mt-3">
          <FormMessage tone="error">{state.message}</FormMessage>
        </div>
      )}
      {tooMany && <p className="mt-3 text-sm font-medium text-plum">Choose up to {INQUIRY_MAX_VENDORS} vendors for one inquiry.</p>}
      <SubmitButton className="mt-4" disabled={chosen.size === 0 || tooMany} pendingText="Starting…">
        {chosen.size === 0 ? `Choose ${plural} to contact` : `Write to ${chosen.size} ${chosen.size === 1 ? singular : plural}`}
      </SubmitButton>
    </form>
  );
}
