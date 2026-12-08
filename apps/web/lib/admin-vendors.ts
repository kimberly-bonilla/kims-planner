import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import type { VendorCategory, VendorRow } from "@kims-planner/core";
import { createClient } from "@/lib/supabase/server";

export type AdminVendorListItem = {
  id: string;
  business_name: string;
  category: VendorCategory;
  city: string;
  is_published: boolean;
  updated_at: string;
};

export type AdminVendor = VendorRow & { id: string; updated_at: string };

/** Every vendor, published or not. RLS only returns unpublished rows to admins. */
export const getAllVendorsForAdmin = cache(async (): Promise<AdminVendorListItem[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("vendors")
    .select("id, business_name, category, city, is_published, updated_at")
    .order("business_name", { ascending: true })
    .limit(2000)
    .returns<AdminVendorListItem[]>();
  if (error) throw new Error(`Could not load vendors: ${error.message}`);
  return data ?? [];
});

/** One vendor with every editable field, or a 404. */
export const getVendorForAdminOr404 = cache(async (vendorId: string): Promise<AdminVendor> => {
  if (!z.uuid().safeParse(vendorId).success) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("vendors")
    .select("id, business_name, category, city, contact_email, phone, website, description, is_published, updated_at")
    .eq("id", vendorId)
    .maybeSingle<AdminVendor>();
  if (error) throw new Error(`Could not load vendor: ${error.message}`);
  if (!data) notFound();
  return data;
});
