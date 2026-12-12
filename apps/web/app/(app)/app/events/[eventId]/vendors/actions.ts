"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  budgetCategoryForVendor,
  confirmMessage,
  isConfirmOutcome,
  isVendorStatus,
  type ConfirmOutcome,
  type VendorCategory,
  type VendorStatus,
} from "@kims-planner/core";
import { requireUser } from "@/lib/auth";
import { READ_ONLY_EVENT_MESSAGE, isEventReadOnly } from "@/lib/event-access";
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
  if (await isEventReadOnly(eventId)) return { ok: false, message: READ_ONLY_EVENT_MESSAGE };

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
  if (await isEventReadOnly(eventId)) return { ok: false, message: READ_ONLY_EVENT_MESSAGE };

  const supabase = await createClient();
  const { error } = await supabase.from("saved_vendors").delete().eq("event_id", eventId).eq("vendor_id", vendorId);
  if (error) return failed;

  refresh(eventId);
  return { ok: true };
}

/** Remove a row from My vendors by its own id (works even if the vendor left the directory). */
export async function removeSavedVendor(eventId: string, savedVendorId: string): Promise<SimpleResult> {
  await requireUser();
  const failed = { ok: false, message: "That vendor couldn't be removed. Please try again." } as const;
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(savedVendorId).success) return failed;
  if (await isEventReadOnly(eventId)) return { ok: false, message: READ_ONLY_EVENT_MESSAGE };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_vendors")
    .delete()
    .eq("id", savedVendorId)
    .eq("event_id", eventId)
    .select("id")
    .maybeSingle();
  if (error || !data) return failed;

  refresh(eventId);
  return { ok: true };
}

/** Move a saved vendor to another status (VST-1). Confirmed goes through confirmVendor. */
export async function setSavedVendorStatus(
  eventId: string,
  savedVendorId: string,
  status: VendorStatus,
): Promise<SimpleResult> {
  await requireUser();
  const failed = { ok: false, message: "That status couldn't be saved. Please try again." } as const;
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(savedVendorId).success || !isVendorStatus(status)) return failed;
  if (await isEventReadOnly(eventId)) return { ok: false, message: READ_ONLY_EVENT_MESSAGE };
  if (status === "confirmed") return failed;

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

export type ConfirmResult = { ok: true; outcome: ConfirmOutcome; message: string } | { ok: false; message: string };

/**
 * Confirm a saved vendor (VST-2, BUD-4): one database transaction marks it
 * Confirmed, saves its contact details and flags its budget line so the user
 * adds the agreed price. With createLine, a missing budget line is created.
 */
export async function confirmVendor(eventId: string, savedVendorId: string, createLine = false): Promise<ConfirmResult> {
  await requireUser();
  const failed = { ok: false, message: "That vendor couldn't be confirmed. Please try again." } as const;
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(savedVendorId).success) return failed;
  if (await isEventReadOnly(eventId)) return { ok: false, message: READ_ONLY_EVENT_MESSAGE };

  const supabase = await createClient();
  // The vendor's category decides the budget category (bakers → Cake). It's read
  // here, not taken from the browser. RLS returns nothing for other users' events.
  const { data: saved } = await supabase
    .from("saved_vendors")
    .select("vendor:vendors(business_name, category), confirmed_snapshot")
    .eq("id", savedVendorId)
    .eq("event_id", eventId)
    .maybeSingle<{
      vendor: { business_name: string; category: VendorCategory } | null;
      confirmed_snapshot: { business_name?: string; category?: VendorCategory } | null;
    }>();
  const name = saved?.vendor?.business_name ?? saved?.confirmed_snapshot?.business_name;
  const category = saved?.vendor?.category ?? saved?.confirmed_snapshot?.category;
  if (!name || !category) return failed;

  const budgetCategory = budgetCategoryForVendor(category);
  const { data, error } = await supabase.rpc("confirm_saved_vendor", {
    target_saved_vendor_id: savedVendorId,
    budget_category: budgetCategory,
    create_budget_line: createLine === true,
  });
  if (error || !isConfirmOutcome(data)) return failed;

  refresh(eventId);
  return { ok: true, outcome: data, message: confirmMessage(name, budgetCategory, data) };
}
