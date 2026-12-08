import { z } from "zod";

/** RSVP statuses in display order (GST-3). */
export const RSVP_STATUSES = ["attending", "declined", "pending"] as const;
export type RsvpStatus = (typeof RSVP_STATUSES)[number];

const LABELS: Record<RsvpStatus, string> = { attending: "Attending", declined: "Declined", pending: "Pending" };

export function rsvpLabel(status: RsvpStatus): string {
  return LABELS[status];
}

const optionalText = (max: number, tooLong: string) =>
  z
    .string()
    .trim()
    .max(max, tooLong)
    .transform((v) => (v === "" ? null : v));

/** Digits, spaces and + ( ) - . plus an optional "x"/"ext" extension, with at least 7 digits. */
const PHONE_CHARS = /^[0-9+().\-\s]*(?:\s*(?:x|ext\.?)\s*[0-9]+)?$/i;

/** Accepted phone formats; shared with vendor profiles (Slice 7). */
export function isValidPhone(value: string): boolean {
  return PHONE_CHARS.test(value) && (value.replace(/(?:x|ext\.?)\s*[0-9]+$/i, "").match(/[0-9]/g)?.length ?? 0) >= 7;
}

export const guestSchema = z.object({
  name: z.string().trim().min(1, "Enter the guest's name.").max(100, "Use 100 characters or fewer."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .transform((v) => (v === "" ? null : v))
    .pipe(z.email("Enter a valid email address.").max(254, "Use 254 characters or fewer.").nullable()),
  phone: optionalText(40, "Use 40 characters or fewer.").refine(
    (v) => v === null || isValidPhone(v),
    "Enter a valid phone number.",
  ),
  // New guests default to Pending (GST-3); an empty value means "not chosen".
  rsvpStatus: z
    .string()
    .transform((v) => (v === "" ? "pending" : v))
    .pipe(z.enum(RSVP_STATUSES, { error: "Choose Attending, Declined or Pending." })),
  notes: optionalText(1000, "Use 1,000 characters or fewer."),
});

export type GuestInput = z.output<typeof guestSchema>;

export type GuestRow = {
  name: string;
  email: string | null;
  phone: string | null;
  rsvp_status: RsvpStatus;
  notes: string | null;
};

export function guestToRow(g: GuestInput): GuestRow {
  return { name: g.name, email: g.email, phone: g.phone, rsvp_status: g.rsvpStatus, notes: g.notes };
}

export function guestToFormValues(row: GuestRow) {
  return {
    name: row.name,
    email: row.email ?? "",
    phone: row.phone ?? "",
    rsvpStatus: row.rsvp_status,
    notes: row.notes ?? "",
  };
}

export type RsvpCounts = { invited: number; attending: number; declined: number; pending: number };

/** Totals shown above the guest list and on the dashboard (GST-4, DSH-2). */
export function countRsvps(guests: readonly { rsvp_status: RsvpStatus }[]): RsvpCounts {
  const counts: RsvpCounts = { invited: guests.length, attending: 0, declined: 0, pending: 0 };
  for (const g of guests) counts[g.rsvp_status] += 1;
  return counts;
}

/** Lowercase and strip accents so "chloe" finds "Chloé". */
function normalize(s: string): string {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

/** Guests whose name or email contains the query (case- and accent-insensitive). */
export function filterGuests<T extends { name: string; email: string | null }>(guests: readonly T[], query: string): T[] {
  const q = normalize(query.trim());
  if (!q) return [...guests];
  return guests.filter((g) => normalize(g.name).includes(q) || (g.email !== null && normalize(g.email).includes(q)));
}

const collator = new Intl.Collator("en", { sensitivity: "base" });

/** A sorted copy, alphabetical by name (accents and case don't affect order). */
export function sortGuestsByName<T extends { name: string }>(guests: readonly T[]): T[] {
  return [...guests].sort((a, b) => collator.compare(a.name, b.name));
}
