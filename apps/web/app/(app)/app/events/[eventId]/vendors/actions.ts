"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isVendorStatus, type VendorStatus } from "@kims-planner/core";
import { requireUser } from "@/lib/auth";
import type { SimpleResult } from "@/lib/form-state";
import { createClient } from "@/lib/supabase/server";

const uuid = z.uuid();
const UNIQUE_VIOLATION = "23505";

/** Refresh the directory hearts, profiles, My vendors and the dashboard card. */
function refresh(eventId: string) {
  revalidatePath("/app/vendors", "layout");
  revalidatePath(`/app/events/${eventId}`, "layout");
}

/** Save a directory vendor to the event as "Saved" (VND-3). */
export async function saveVendor(eventId: string, vendorId: string): Promise<SimpleResult> {
  await requireUser();
  const failed = { ok: false, message: "That vendor couldn't be saved. Please try again." } as const;
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(vendorId).success) return failed;

  const supabase = await createClient();
  // RLS checks the event is the user's and the vendor is in the directory.
  const { error } = await supabase.from("saved_vendors").insert({ event_id: eventId, vendor_id: vendorId });
  // Saved twice (another tab, a double tap): it's already where the user wants it.
  if (error && error.code !== UNIQUE_VIOLATION) return failed;

  refresh(eventId);
  return { ok: true };
}

/** Remove a vendor from the event's list (its status is lost). */
export async function unsaveVendor(eventId: string, vendorId: string): Promise<SimpleResult> {
  await requireUser();
  const failed = { ok: false, message: "That vendor couldn't be removed. Please try again." } as const;
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(vendorId).success) return failed;

  const supabase = await createClient();
  const { error } = await supabase.from("saved_vendors").delete().eq("event_id", eventId).eq("vendor_id", vendorId);
  if (error) return failed;

  refresh(eventId);
  return { ok: true };
}

/** Move a saved vendor to another status (VST-1). */
export async function setSavedVendorStatus(
  eventId: string,
  savedVendorId: string,
  status: VendorStatus,
): Promise<SimpleResult> {
  await requireUser();
  const failed = { ok: false, message: "That status couldn't be saved. Please try again." } as const;
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(savedVendorId).success || !isVendorStatus(status)) return failed;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_vendors")
    .update({ status })
    .eq("id", savedVendorId)
    .eq("event_id", eventId)
    .select("id")
    .maybeSingle();
  if (error || !data) return failed;

  refresh(eventId);
  return { ok: true };
}
