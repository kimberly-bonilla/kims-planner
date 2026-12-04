import { z } from "zod";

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
