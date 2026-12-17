import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import {
  budgetCategoryForVendor,
  eventTypeLabel,
  formatMoney,
  prefillInquiryDetails,
  readInquiryDetails,
  vendorCategoryLabel,
  type AttachmentKind,
  type InquiryDetails,
  type InquiryStatus,
  type SendStatus,
  type VendorCategory,
} from "@kims-planner/core";
import { getBudget } from "@/lib/budget";
import type { EventRow } from "@/lib/events";
import { getRsvpCounts } from "@/lib/guests";
import { createClient } from "@/lib/supabase/server";

export const INQUIRY_BUCKET = "inquiry-attachments";
/** Thumbnails are shown through signed links that expire after an hour. */
const SIGNED_URL_SECONDS = 60 * 60;

export type InquirySummary = {
  id: string;
  category: VendorCategory;
  status: InquiryStatus;
  vendorNames: string[];
  photoCount: number;
  updated_at: string;
};

type SummaryRow = {
  id: string;
  category: VendorCategory;
  status: InquiryStatus;
  updated_at: string;
  inquiry_vendors: { vendor_name: string | null; saved_vendor: { vendor: { business_name: string } | null } | null }[];
  inquiry_attachments: { count: number }[];
};

/** An event's inquiries, most recently changed first. */
export const getInquiries = cache(async (eventId: string): Promise<InquirySummary[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("inquiries")
    .select(
      "id, category, status, updated_at, inquiry_vendors(vendor_name, saved_vendor:saved_vendors(vendor:vendors(business_name))), inquiry_attachments(count)",
    )
    .eq("event_id", eventId)
    .order("updated_at", { ascending: false })
    .returns<SummaryRow[]>();
  if (error) throw new Error(`Could not load inquiries: ${error.message}`);
  return (data ?? []).map((row) => ({
    id: row.id,
    category: row.category,
    status: row.status,
    updated_at: row.updated_at,
    vendorNames: row.inquiry_vendors
      .map((v) => v.saved_vendor?.vendor?.business_name ?? v.vendor_name)
      .filter((n): n is string => Boolean(n))
      .sort((a, b) => a.localeCompare(b)),
    photoCount: row.inquiry_attachments[0]?.count ?? 0,
  }));
});

export type Attachment = { id: string; kind: AttachmentKind; path: string; url: string | null };

export type Inquiry = {
  id: string;
  eventId: string;
  category: VendorCategory;
  status: InquiryStatus;
  details: InquiryDetails;
  notes: string;
  questions: string[];
  updated_at: string;
  /** The email being edited (AI-written, then the user's edits), if any. */
  draftEmail: { subject: string; body: string } | null;
  /** The text the user approved. */
  approvedEmail: { subject: string; body: string } | null;
  vendors: InquiryVendor[];
  attachments: Attachment[];
};

export type InquiryVendor = {
  id: string;
  name: string;
  city: string;
  sendStatus: SendStatus;
  sentAt: string | null;
  error: string | null;
};

type InquiryRow = {
  id: string;
  event_id: string;
  category: VendorCategory;
  status: InquiryStatus;
  event_details: unknown;
  notes: string;
  questions: string[];
  updated_at: string;
  draft_email_subject: string | null;
  draft_email_body: string | null;
  approved_email_subject: string | null;
  approved_email_body: string | null;
  inquiry_vendors: {
    id: string;
    send_status: SendStatus;
    sent_at: string | null;
    error: string | null;
    vendor_name: string | null;
    saved_vendor: { vendor: { business_name: string; city: string } | null } | null;
  }[];
  inquiry_attachments: { id: string; kind: AttachmentKind; storage_path: string; created_at: string }[];
};

/** One inquiry in this event, with its vendors and photos (signed thumbnail links), or a 404. */
export const getInquiryOr404 = cache(async (eventId: string, inquiryId: string): Promise<Inquiry> => {
  if (!z.uuid().safeParse(inquiryId).success) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("inquiries")
    .select(
      "id, event_id, category, status, event_details, notes, questions, updated_at, draft_email_subject, draft_email_body, approved_email_subject, approved_email_body, inquiry_vendors(id, send_status, sent_at, error, vendor_name, saved_vendor:saved_vendors(vendor:vendors(business_name, city))), inquiry_attachments(id, kind, storage_path, created_at)",
    )
    .eq("id", inquiryId)
    .eq("event_id", eventId)
    .maybeSingle<InquiryRow>();
  if (error) throw new Error(`Could not load the inquiry: ${error.message}`);
  if (!data) notFound();

  const files = [...data.inquiry_attachments].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const urls = new Map<string, string>();
  if (files.length > 0) {
    const { data: signed } = await supabase.storage
      .from(INQUIRY_BUCKET)
      .createSignedUrls(
        files.map((f) => f.storage_path),
        SIGNED_URL_SECONDS,
      );
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }

  return {
    id: data.id,
    eventId: data.event_id,
    category: data.category,
    status: data.status,
    details: readInquiryDetails(data.event_details),
    notes: data.notes,
    questions: data.questions,
    updated_at: data.updated_at,
    draftEmail:
      data.draft_email_subject !== null || data.draft_email_body !== null
        ? { subject: data.draft_email_subject ?? "", body: data.draft_email_body ?? "" }
        : null,
    approvedEmail:
      data.approved_email_subject !== null && data.approved_email_body !== null
        ? { subject: data.approved_email_subject, body: data.approved_email_body }
        : null,
    vendors: data.inquiry_vendors
      .flatMap((v) => {
        // A contacted vendor removed from My vendors keeps its conversation, by the name it had.
        const name = v.saved_vendor?.vendor?.business_name ?? v.vendor_name;
        return name
          ? [{ id: v.id, name, city: v.saved_vendor?.vendor?.city ?? "", sendStatus: v.send_status, sentAt: v.sent_at, error: v.error }]
          : [];
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
    attachments: files.map((f) => ({ id: f.id, kind: f.kind, path: f.storage_path, url: urls.get(f.storage_path) ?? null })),
  };
});

export type ContactableGroup = {
  category: VendorCategory;
  label: string;
  vendors: { id: string; name: string; city: string; contactable: boolean }[];
};

type SavedRow = {
  id: string;
  vendor: { business_name: string; category: VendorCategory; city: string; contact_email: string | null } | null;
};

/**
 * The event's saved vendors that are still in the directory, by category,
 * marking those that can be emailed (they have an address).
 */
export const getContactableVendors = cache(async (eventId: string): Promise<ContactableGroup[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_vendors")
    .select("id, vendor:vendors(business_name, category, city, contact_email)")
    .eq("event_id", eventId)
    .returns<SavedRow[]>();
  if (error) throw new Error(`Could not load saved vendors: ${error.message}`);
  const groups = new Map<VendorCategory, ContactableGroup>();
  for (const row of data ?? []) {
    if (!row.vendor) continue;
    const { category } = row.vendor;
    const group = groups.get(category) ?? { category, label: vendorCategoryLabel(category), vendors: [] };
    group.vendors.push({ id: row.id, name: row.vendor.business_name, city: row.vendor.city, contactable: row.vendor.contact_email !== null });
    groups.set(category, group);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, vendors: g.vendors.sort((a, b) => a.name.localeCompare(b.name)) }))
    .sort((a, b) => a.label.localeCompare(b.label));
});

/**
 * What a new inquiry tells vendors, from the event, its guest list (everyone
 * not declined) and the category's estimated budget.
 */
export async function prefillDetailsFor(event: EventRow, category: VendorCategory): Promise<InquiryDetails> {
  const [counts, budget] = await Promise.all([getRsvpCounts(event.id), getBudget(event.id)]);
  const budgetName = budgetCategoryForVendor(category).toLowerCase();
  const categoryIds = new Set(budget.categories.filter((c) => c.name.trim().toLowerCase() === budgetName).map((c) => c.id));
  const estimates = budget.expenses.filter((e) => categoryIds.has(e.category_id) && e.estimated_cents !== null);
  const total = estimates.reduce((sum, e) => sum + (e.estimated_cents ?? 0), 0);
  return prefillInquiryDetails({
    eventType: eventTypeLabel(event.type, event.custom_type),
    eventDate: event.event_date,
    city: event.city,
    venue: event.venue,
    guestCount: counts.attending + counts.pending,
    budget: estimates.length > 0 && total > 0 ? formatMoney(total, event.currency) : null,
  });
}
