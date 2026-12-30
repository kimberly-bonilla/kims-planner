"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { comparisonChangesSchema, type ComparisonChanges } from "@kims-planner/core";
import { requireUser } from "@/lib/auth";
import { getIsPremium } from "@/lib/billing/premium";
import { READ_ONLY_EVENT_MESSAGE, isEventReadOnly } from "@/lib/event-access";
import type { SimpleResult } from "@/lib/form-state";
import { createClient } from "@/lib/supabase/server";

const uuid = z.uuid();

/** Saves what the user typed about a vendor (CMP-1). Only the fields given change. */
export async function upsertComparisonNotes(eventId: string, savedVendorId: string, changes: ComparisonChanges): Promise<SimpleResult> {
  await requireUser();
  const failed = { ok: false, message: "That couldn't be saved." } as const;
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(savedVendorId).success) return failed;
  const parsed = comparisonChangesSchema.safeParse(changes);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? failed.message };
  if (!(await getIsPremium())) return { ok: false, message: "Comparing vendors needs Premium." };
  if (await isEventReadOnly(eventId)) return { ok: false, message: READ_ONLY_EVENT_MESSAGE };

  const supabase = await createClient();
  // RLS checks the vendor is saved to the user's own event, and Premium again.
  const { error } = await supabase.rpc("save_comparison_notes", {
    target_saved_vendor_id: savedVendorId,
    new_price: parsed.data.price ?? null,
    new_availability: parsed.data.availability ?? null,
    new_services: parsed.data.services ?? null,
    new_notes: parsed.data.notes ?? null,
  });
  if (error) return failed;

  // Both places that show these notes.
  revalidatePath(`/app/events/${eventId}/compare`);
  revalidatePath(`/app/events/${eventId}/hub`, "layout");
  return { ok: true };
}
