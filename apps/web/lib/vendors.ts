import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { VENDOR_PAGE_SIZE, type VendorCategory, type VendorSearch } from "@kims-planner/core";
import { createClient } from "@/lib/supabase/server";

export type VendorListItem = {
  id: string;
  business_name: string;
  category: VendorCategory;
  city: string;
  description: string | null;
};

export type VendorProfile = VendorListItem & {
  contact_email: string | null;
  phone: string | null;
  website: string | null;
  is_published: boolean;
};

/**
 * One page of the directory (VND-1). Filters and text go to the database as
 * function arguments, never pasted into a query string.
 */
export async function searchVendors(search: VendorSearch): Promise<{ vendors: VendorListItem[]; total: number }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .rpc("search_vendors", {
      search_text: search.q || null,
      category_filter: search.category,
      city_filter: search.city,
      page_size: VENDOR_PAGE_SIZE,
      page_offset: (search.page - 1) * VENDOR_PAGE_SIZE,
    });
  if (error) throw new Error(`Could not search vendors: ${error.message}`);
  // rpc() results are untyped here (no generated database types yet).
  const rows = (data ?? []) as (VendorListItem & { total_count: number | string })[];
  return {
    vendors: rows.map(({ id, business_name, category, city, description }) => ({ id, business_name, category, city, description })),
    total: rows.length > 0 ? Number(rows[0]!.total_count) : 0,
  };
}

/** Cities with at least one published vendor, for the city filter. */
export const getVendorCities = cache(async (): Promise<string[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("vendor_cities");
  if (error) throw new Error(`Could not load vendor cities: ${error.message}`);
  return ((data ?? []) as { city: string }[]).map((row) => row.city);
});

/** A vendor profile (VND-2), or a 404. RLS hides unpublished profiles from everyone except admins. */
export const getVendorOr404 = cache(async (vendorId: string): Promise<VendorProfile> => {
  if (!z.uuid().safeParse(vendorId).success) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("vendors")
    .select("id, business_name, category, city, description, contact_email, phone, website, is_published")
    .eq("id", vendorId)
    .maybeSingle<VendorProfile>();
  if (error) throw new Error(`Could not load vendor: ${error.message}`);
  if (!data) notFound();
  return data;
});
