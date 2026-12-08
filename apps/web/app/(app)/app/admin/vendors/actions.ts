"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { firstFieldErrors, vendorSchema, vendorToRow, type VendorFormValues } from "@kims-planner/core";
import { isAdmin, requireUser } from "@/lib/auth";
import type { FormState, SimpleResult } from "@/lib/form-state";
import { createClient } from "@/lib/supabase/server";

export type VendorFormState = FormState<VendorFormValues>;

const uuid = z.uuid();
const GENERIC = "Something went wrong saving the vendor. Please try again.";
const NOT_ALLOWED = "You don't have permission to manage vendors.";

/**
 * Every admin action checks the user first. The database refuses non-admin
 * writes anyway (RLS); this gives a clear message and skips the query.
 */
async function adminOnly(): Promise<boolean> {
  await requireUser();
  return isAdmin();
}

/** Refresh the directory, profiles and the admin pages. */
function refresh() {
  revalidatePath("/app/vendors", "layout");
  revalidatePath("/app/admin/vendors", "layout");
}

function readForm(formData: FormData): VendorFormValues {
  const text = (name: string) => String(formData.get(name) ?? "");
  return {
    businessName: text("businessName"),
    category: text("category"),
    city: text("city"),
    contactEmail: text("contactEmail"),
    phone: text("phone"),
    website: text("website"),
    description: text("description"),
    // An unticked checkbox isn't sent at all.
    isPublished: formData.get("isPublished") === "on",
  };
}

export async function createVendor(_prev: VendorFormState, formData: FormData): Promise<VendorFormState> {
  const values = readForm(formData);
  if (!(await adminOnly())) return { status: "error", message: NOT_ALLOWED, values };

  const parsed = vendorSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: firstFieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { data, error } = await supabase.from("vendors").insert(vendorToRow(parsed.data)).select("id").single();
  if (error || !data) return { status: "error", message: GENERIC, values };

  refresh();
  redirect(`/app/admin/vendors/${data.id}?created=1`);
}

export async function updateVendor(vendorId: string, _prev: VendorFormState, formData: FormData): Promise<VendorFormState> {
  const values = readForm(formData);
  if (!(await adminOnly())) return { status: "error", message: NOT_ALLOWED, values };
  if (!uuid.safeParse(vendorId).success) return { status: "error", message: GENERIC, values };

  const parsed = vendorSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: firstFieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("vendors")
    .update(vendorToRow(parsed.data))
    .eq("id", vendorId)
    .select("id")
    .maybeSingle();
  if (error || !data) return { status: "error", message: GENERIC, values };

  refresh();
  return {
    status: "saved",
    message: parsed.data.isPublished ? "Changes saved." : "Changes saved. This vendor is hidden from the directory.",
  };
}

/** Publish or hide a vendor from the list (VND-4). */
export async function setVendorPublished(vendorId: string, published: boolean): Promise<SimpleResult> {
  if (!(await adminOnly())) return { ok: false, message: NOT_ALLOWED };
  if (!uuid.safeParse(vendorId).success || typeof published !== "boolean") return { ok: false, message: GENERIC };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("vendors")
    .update({ is_published: published })
    .eq("id", vendorId)
    .select("business_name")
    .maybeSingle();
  if (error || !data) return { ok: false, message: GENERIC };

  refresh();
  return {
    ok: true,
    message: published ? `${data.business_name} is now in the directory.` : `${data.business_name} is now hidden.`,
  };
}

export async function deleteVendor(vendorId: string): Promise<SimpleResult> {
  if (!(await adminOnly())) return { ok: false, message: NOT_ALLOWED };
  if (!uuid.safeParse(vendorId).success) return { ok: false, message: GENERIC };

  const supabase = await createClient();
  const { data, error } = await supabase.from("vendors").delete().eq("id", vendorId).select("id").maybeSingle();
  if (error || !data) return { ok: false, message: "That vendor couldn't be deleted. Please try again." };

  refresh();
  redirect("/app/admin/vendors?deleted=1");
}
