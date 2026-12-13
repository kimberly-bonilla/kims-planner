import { z } from "zod";
import { isValidPhone } from "./guests";

/** VND-1: the ten directory categories, in the order the app shows them. */
export const VENDOR_CATEGORIES = [
  { value: "bakers", label: "Bakers", singular: "Baker" },
  { value: "photographers", label: "Photographers", singular: "Photographer" },
  { value: "florists", label: "Florists", singular: "Florist" },
  { value: "makeup_artists", label: "Makeup artists", singular: "Makeup artist" },
  { value: "hairstylists", label: "Hairstylists", singular: "Hairstylist" },
  { value: "djs", label: "DJs", singular: "DJ" },
  { value: "caterers", label: "Caterers", singular: "Caterer" },
  { value: "venues", label: "Venues", singular: "Venue" },
  { value: "decorators", label: "Decorators", singular: "Decorator" },
  { value: "transportation", label: "Transportation", singular: "Transportation" },
] as const;

export type VendorCategory = (typeof VENDOR_CATEGORIES)[number]["value"];

const VENDOR_CATEGORY_VALUES = VENDOR_CATEGORIES.map((c) => c.value) as [VendorCategory, ...VendorCategory[]];

/** "Bakers" (plural, for filters) or "Baker" (singular, for a profile). */
export function vendorCategoryLabel(category: VendorCategory, form: "plural" | "singular" = "plural"): string {
  const found = VENDOR_CATEGORIES.find((c) => c.value === category);
  if (!found) return "Vendor";
  return form === "plural" ? found.label : found.singular;
}

/** Results per page in the directory. */
export const VENDOR_PAGE_SIZE = 24;
const MAX_PAGE = 1000;

export type VendorSearch = {
  q: string;
  category: VendorCategory | null;
  city: string | null;
  page: number;
};

type SearchParams = Record<string, string | string[] | undefined>;

/** First value of a query parameter (?q=a&q=b gives "a"). */
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

const vendorSearchSchema = z.object({
  // Collapse runs of spaces; long input is cut rather than rejected.
  q: z
    .string()
    .transform((v) => v.trim().replace(/\s+/g, " ").slice(0, 100))
    .catch(""),
  category: z.enum(VENDOR_CATEGORY_VALUES).nullable().catch(null),
  city: z
    .string()
    .transform((v) => v.trim().slice(0, 80) || null)
    .nullable()
    .catch(null),
  page: z.coerce.number().int().min(1).max(MAX_PAGE).catch(1),
});

/**
 * Reads the directory's URL (?q=&category=&city=&page=). Never throws:
 * anything invalid (an unknown category, page "abc") falls back to the default,
 * so a hand-edited or old link still shows a sensible page.
 */
export function parseVendorSearch(params: SearchParams): VendorSearch {
  return vendorSearchSchema.parse({
    q: first(params.q) ?? "",
    category: first(params.category) ?? null,
    city: first(params.city) ?? null,
    page: first(params.page) ?? 1,
  });
}

/**
 * Link to the directory with some filters changed. Changing a filter goes back
 * to page 1 unless a page is given. Defaults are left out of the URL.
 */
export function vendorSearchHref(current: VendorSearch, changes: Partial<VendorSearch> = {}): string {
  const filtersChanged = (["q", "category", "city"] as const).some((k) => k in changes && changes[k] !== current[k]);
  const next: VendorSearch = { ...current, ...changes, page: changes.page ?? (filtersChanged ? 1 : current.page) };
  const pairs: [string, string][] = [];
  if (next.q) pairs.push(["q", next.q]);
  if (next.category) pairs.push(["category", next.category]);
  if (next.city) pairs.push(["city", next.city]);
  if (next.page > 1) pairs.push(["page", String(next.page)]);
  // encodeURIComponent rather than URLSearchParams: core runs on web and mobile with no DOM typings.
  const query = pairs.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  return query ? `/app/vendors?${query}` : "/app/vendors";
}

export function hasVendorFilters(search: VendorSearch): boolean {
  return Boolean(search.q || search.category || search.city);
}

/** Page heading: "Bakers in Toronto", "Vendors in Chicago", "All vendors". */
export function vendorSearchTitle(search: Pick<VendorSearch, "category" | "city">): string {
  const what = search.category ? vendorCategoryLabel(search.category) : search.city ? "Vendors" : "All vendors";
  return search.city ? `${what} in ${search.city}` : what;
}

/** "3 vendors", "1 vendor matching “cake”". */
export function vendorResultsSummary(total: number, q: string): string {
  const count = `${total} ${total === 1 ? "vendor" : "vendors"}`;
  return q ? `${count} matching “${q}”` : count;
}

/** Only http(s) links are ever rendered (never javascript: or data: URLs). */
export function safeWebsiteUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  // Scheme must be http(s), followed by a host; no spaces anywhere (same rule as the database check).
  return /^https?:\/\/[^\s/?#]+[^\s]*$/i.test(trimmed) ? trimmed : null;
}

/** "https://www.example.com/" -> "example.com" for display. */
export function websiteLabel(url: string): string {
  return url
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/$/, "");
}

/** "(416) 555-0101" -> "tel:4165550101"; keeps a leading "+". */
export function phoneHref(phone: string): string {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/[^\d]/g, "");
  return `tel:${trimmed.startsWith("+") ? "+" : ""}${digits}`;
}

// ---------------------------------------------------------------------------
// Admin vendor form (VND-4, Slice 7)
// ---------------------------------------------------------------------------

/** What the admin form sends (all text, plus the Published checkbox). */
export type VendorFormValues = {
  businessName: string;
  category: string;
  city: string;
  contactEmail: string;
  phone: string;
  website: string;
  description: string;
  isPublished: boolean;
};

const optionalVendorText = (max: number, tooLong: string) =>
  z
    .string()
    .trim()
    .max(max, tooLong)
    .transform((v) => (v === "" ? null : v));

/** A website needs a scheme, a host with a dot, and no spaces. */
const WEBSITE = /^https?:\/\/[^\s/?#.]+(?:\.[^\s/?#.]+)+(?:[/?#]\S*)?$/i;

export const vendorSchema = z.object({
  businessName: z.string().trim().min(1, "Enter the business name.").max(120, "Use 120 characters or fewer."),
  category: z.enum(VENDOR_CATEGORY_VALUES, { error: "Choose a category." }),
  city: z.string().trim().min(1, "Enter the city.").max(80, "Use 80 characters or fewer."),
  contactEmail: z
    .string()
    .trim()
    .toLowerCase()
    .transform((v) => (v === "" ? null : v))
    .pipe(z.email("Enter a valid email address.").max(254, "Use 254 characters or fewer.").nullable()),
  phone: optionalVendorText(40, "Use 40 characters or fewer.").refine(
    (v) => v === null || isValidPhone(v),
    "Enter a valid phone number.",
  ),
  // "example.com" is accepted and stored as "https://example.com".
  website: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : /^https?:\/\//i.test(v) ? v : `https://${v}`))
    .refine((v) => v === null || (v.length <= 300 && WEBSITE.test(v)), "Enter a website like example.com."),
  description: optionalVendorText(2000, "Use 2,000 characters or fewer."),
  isPublished: z.boolean(),
});

export type VendorInput = z.output<typeof vendorSchema>;

export type VendorRow = {
  business_name: string;
  category: VendorCategory;
  city: string;
  contact_email: string | null;
  phone: string | null;
  website: string | null;
  description: string | null;
  is_published: boolean;
};

export function vendorToRow(v: VendorInput): VendorRow {
  return {
    business_name: v.businessName,
    category: v.category,
    city: v.city,
    contact_email: v.contactEmail,
    phone: v.phone,
    website: v.website,
    description: v.description,
    is_published: v.isPublished,
  };
}

export function vendorToFormValues(row: VendorRow): VendorFormValues {
  return {
    businessName: row.business_name,
    category: row.category,
    city: row.city,
    contactEmail: row.contact_email ?? "",
    phone: row.phone ?? "",
    website: row.website ?? "",
    description: row.description ?? "",
    isPublished: row.is_published,
  };
}

export const EMPTY_VENDOR_FORM: VendorFormValues = {
  businessName: "",
  category: "",
  city: "",
  contactEmail: "",
  phone: "",
  website: "",
  description: "",
  isPublished: true,
};

/** For use mid-sentence: "bakers", "makeup artists", but "DJs" stays as is. */
export function midSentence(label: string): string {
  return label.replace(/^[A-Z][a-z]/, (m) => m.toLowerCase());
}
