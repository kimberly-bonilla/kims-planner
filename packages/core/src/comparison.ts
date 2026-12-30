import { z } from "zod";
import { VENDOR_CATEGORIES, type VendorCategory } from "./vendors";
import type { VendorStatus } from "./saved-vendors";

/**
 * CMP-1: what the user writes down about each vendor, in the order shown.
 * Always typed by the user, never filled in from vendors' emails. The limits
 * match the comparison_notes table.
 */
export const COMPARISON_FIELDS = [
  { key: "price", label: "Price", maxLength: 200, placeholder: "e.g. $450 with delivery" },
  { key: "availability", label: "Availability", maxLength: 500, placeholder: "e.g. Free on our date" },
  { key: "services", label: "Services", maxLength: 2000, placeholder: "What's included" },
  { key: "notes", label: "Notes", maxLength: 2000, placeholder: "What you think of them" },
] as const;

export type ComparisonField = (typeof COMPARISON_FIELDS)[number]["key"];
export type ComparisonNotes = Record<ComparisonField, string>;

export const EMPTY_COMPARISON_NOTES: ComparisonNotes = { price: "", availability: "", services: "", notes: "" };

const field = (key: ComparisonField) => {
  const { label, maxLength } = COMPARISON_FIELDS.find((f) => f.key === key)!;
  return z.string().trim().max(maxLength, `${label} can be up to ${maxLength} characters.`).optional();
};

/** The fields being saved. Fields left out stay as they are. */
export const comparisonChangesSchema = z
  .strictObject({ price: field("price"), availability: field("availability"), services: field("services"), notes: field("notes") })
  .refine((changes) => Object.values(changes).some((v) => v !== undefined), "Nothing to save.");

export type ComparisonChanges = z.infer<typeof comparisonChangesSchema>;

export function hasComparisonNotes(notes: ComparisonNotes): boolean {
  return COMPARISON_FIELDS.some((f) => notes[f.key] !== "");
}

/** Messages with a vendor across every inquiry in the event. */
export type ComparisonHistory = {
  messageCount: number;
  lastReplyAt: string | null;
  /** The conversation with the latest activity. */
  conversationId: string;
};

export type ComparisonVendor = {
  savedVendorId: string;
  name: string;
  category: VendorCategory;
  status: VendorStatus;
  notes: ComparisonNotes;
  history: ComparisonHistory | null;
};

export type ComparisonSources = {
  vendors: readonly { id: string; business_name: string; category: VendorCategory; status: VendorStatus }[];
  /** Newest activity first. */
  conversations: readonly {
    id: string;
    savedVendorId: string | null;
    vendorName: string;
    category: VendorCategory;
    status: VendorStatus | null;
    messageCount: number;
    lastReplyAt: string | null;
  }[];
  notes: Readonly<Record<string, ComparisonNotes>>;
};

export type ComparisonGroup = {
  category: VendorCategory;
  label: string;
  /** Vendors to compare, by name. */
  vendors: ComparisonVendor[];
  /** Contacted vendors who haven't replied, so aren't compared yet. */
  waiting: number;
};

const collator = new Intl.Collator("en", { sensitivity: "base" });

/**
 * The vendors to compare in each category: everyone who replied (by email, or
 * marked Replied or Confirmed by hand) and anyone the user wrote notes about.
 */
export function buildComparison({ vendors, conversations, notes }: ComparisonSources): ComparisonGroup[] {
  const all = new Map<string, ComparisonVendor>();
  for (const v of vendors) {
    all.set(v.id, { savedVendorId: v.id, name: v.business_name, category: v.category, status: v.status, notes: notes[v.id] ?? EMPTY_COMPARISON_NOTES, history: null });
  }
  for (const c of conversations) {
    // Removed from My vendors: nothing to attach notes to.
    if (!c.savedVendorId || !c.status) continue;
    // A vendor hidden from the directory is still known from its conversation.
    const vendor = all.get(c.savedVendorId) ?? {
      savedVendorId: c.savedVendorId,
      name: c.vendorName,
      category: c.category,
      status: c.status,
      notes: notes[c.savedVendorId] ?? EMPTY_COMPARISON_NOTES,
      history: null,
    };
    const before = vendor.history;
    vendor.history = {
      messageCount: (before?.messageCount ?? 0) + c.messageCount,
      lastReplyAt: latest(before?.lastReplyAt ?? null, c.lastReplyAt),
      conversationId: before?.conversationId ?? c.id,
    };
    all.set(c.savedVendorId, vendor);
  }

  const compared = (v: ComparisonVendor) =>
    v.status === "replied" || v.status === "confirmed" || Boolean(v.history?.lastReplyAt) || hasComparisonNotes(v.notes);

  return VENDOR_CATEGORIES.map(({ value, label }) => {
    const inCategory = [...all.values()].filter((v) => v.category === value);
    return {
      category: value,
      label,
      vendors: inCategory.filter(compared).sort((a, b) => collator.compare(a.name, b.name)),
      waiting: inCategory.filter((v) => !compared(v) && v.status === "contacted").length,
    };
  }).filter((g) => g.vendors.length > 0 || g.waiting > 0);
}

function latest(a: string | null, b: string | null): string | null {
  if (!a || !b) return a ?? b;
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

/**
 * The category to show: the one asked for if there's something in it, else
 * the first with vendors to compare, else the first with any.
 */
export function pickComparisonGroup(groups: readonly ComparisonGroup[], category: unknown): ComparisonGroup | null {
  return groups.find((g) => g.category === category) ?? groups.find((g) => g.vendors.length > 0) ?? groups[0] ?? null;
}

export function compareHref(eventId: string, category?: VendorCategory): string {
  return `/app/events/${eventId}/compare${category ? `?category=${category}` : ""}`;
}
