import "server-only";
import { cache } from "react";
import {
  budgetCategoryForVendor,
  type VendorCategory,
  type VendorStatus,
} from "@kims-planner/core";
import { createClient } from "@/lib/supabase/server";

export type SavedVendor = {
  id: string;
  status: VendorStatus;
  /** null when the vendor was deleted from the directory (kept because it's confirmed). */
  vendor_id: string | null;
  business_name: string;
  category: VendorCategory;
  city: string;
  /** false when the vendor is no longer in the directory (hidden or deleted). */
  listed: boolean;
  /** The budget category confirming uses, e.g. "Cake" for bakers. */
  budget_category: string;
  /** Its linked budget line, if any (Slice 9). */
  budget_line: { category: string; needs_price: boolean } | null;
  /** From the directory, or as saved when the vendor was confirmed. */
  contact: { email: string | null; phone: string | null; website: string | null };
};

type Details = {
  business_name: string;
  category: VendorCategory;
  city: string;
  contact_email: string | null;
  phone: string | null;
  website: string | null;
};

type SavedVendorRow = {
  id: string;
  status: VendorStatus;
  vendor_id: string | null;
  // null when the vendor has since been hidden or deleted (RLS / foreign key).
  vendor: Details | null;
  // The details saved when the vendor was confirmed.
  confirmed_snapshot: Partial<Details> | null;
  budget_lines: { needs_price: boolean; category: { name: string } | null }[];
};

function fromSnapshot(snapshot: Partial<Details> | null): Details | null {
  if (!snapshot?.business_name || !snapshot.category || !snapshot.city) return null;
  return {
    business_name: snapshot.business_name,
    category: snapshot.category,
    city: snapshot.city,
    contact_email: snapshot.contact_email ?? null,
    phone: snapshot.phone ?? null,
    website: snapshot.website ?? null,
  };
}

/**
 * An event's saved vendors (VND-3). Vendors no longer in the directory are
 * still shown when they were confirmed (from the saved snapshot); otherwise
 * they're only counted, because their details can't be shown.
 */
export const getSavedVendors = cache(
  async (eventId: string): Promise<{ vendors: SavedVendor[]; unlistedCount: number }> => {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("saved_vendors")
      .select(
        "id, status, vendor_id, confirmed_snapshot, vendor:vendors(business_name, category, city, contact_email, phone, website), budget_lines:expenses!expenses_source_saved_vendor_fkey(needs_price, category:budget_categories(name))",
      )
      .eq("event_id", eventId)
      .returns<SavedVendorRow[]>();
    if (error) throw new Error(`Could not load saved vendors: ${error.message}`);
    const rows = data ?? [];
    const vendors = rows.flatMap((row): SavedVendor[] => {
      const details = row.vendor ?? fromSnapshot(row.confirmed_snapshot);
      if (!details) return [];
      const line = row.budget_lines[0];
      return [
        {
          id: row.id,
          status: row.status,
          vendor_id: row.vendor_id,
          business_name: details.business_name,
          category: details.category,
          city: details.city,
          contact: { email: details.contact_email, phone: details.phone, website: details.website },
          listed: row.vendor !== null,
          budget_category: budgetCategoryForVendor(details.category),
          budget_line: line ? { category: line.category?.name ?? budgetCategoryForVendor(details.category), needs_price: line.needs_price } : null,
        },
      ];
    });
    return { vendors, unlistedCount: rows.length - vendors.length };
  },
);

/** vendor id → status, for the hearts in the directory and on profiles. */
export const getSavedVendorStatuses = cache(async (eventId: string): Promise<Record<string, VendorStatus>> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_vendors")
    .select("vendor_id, status")
    .eq("event_id", eventId)
    .not("vendor_id", "is", null)
    .returns<{ vendor_id: string; status: VendorStatus }[]>();
  if (error) throw new Error(`Could not load saved vendors: ${error.message}`);
  return Object.fromEntries((data ?? []).map((row) => [row.vendor_id, row.status]));
});
