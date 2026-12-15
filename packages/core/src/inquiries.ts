import { z } from "zod";
import type { VendorCategory } from "./vendors";

/**
 * Inquiries (Slice 14, OUT-1…OUT-3): one message to several vendors in the
 * same category. The limits match public.inquiries and the storage bucket in
 * the database.
 */
export const INQUIRY_MAX_VENDORS = 20;
export const INQUIRY_MAX_QUESTIONS = 10;
export const INQUIRY_QUESTION_MAX_LENGTH = 300;
export const INQUIRY_NOTES_MAX_LENGTH = 2000;
export const INQUIRY_MAX_ATTACHMENTS = 10;
export const INQUIRY_MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const INQUIRY_ATTACHMENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/** Photos are resized in the browser to fit this many pixels on the longest side. */
export const INQUIRY_PHOTO_MAX_DIMENSION = 2400;

export const INQUIRY_STATUSES = ["draft", "approved", "sending", "sent"] as const;
export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];

const STATUS_LABELS: Record<InquiryStatus, string> = {
  draft: "Draft",
  approved: "Approved",
  sending: "Sending",
  sent: "Sent",
};

export function inquiryStatusLabel(status: InquiryStatus): string {
  return STATUS_LABELS[status];
}

/** The builder's steps (StepIndicator). See inquiryStep in inquiry-email.ts. */
export const INQUIRY_STEPS = ["Details", "Draft", "Review", "Sent"] as const;

export const ATTACHMENT_KINDS = ["photo", "palette"] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];

export function isAttachmentKind(value: unknown): value is AttachmentKind {
  return typeof value === "string" && (ATTACHMENT_KINDS as readonly string[]).includes(value);
}

/** Questions most vendors in each category are asked, to start the list. */
const CATEGORY_QUESTIONS: Record<VendorCategory, string[]> = {
  bakers: ["What would a cake for our guest count cost?", "Do you offer tastings?", "Is delivery and setup included?"],
  photographers: ["Which packages do you offer, and what do they include?", "How many hours of coverage do you recommend?", "When would we receive our photos?"],
  florists: ["What would bouquets and centrepieces cost for our event?", "Which flowers are in season on our date?", "Is delivery and setup included?"],
  makeup_artists: ["What do you charge per person?", "Do you offer a trial?", "Do you travel to the venue?"],
  hairstylists: ["What do you charge per person?", "Do you offer a trial?", "Do you travel to the venue?"],
  djs: ["Which packages do you offer, and what do they include?", "Do you provide sound and lighting equipment?", "Can we choose the music in advance?"],
  caterers: ["What would catering cost per guest?", "Can you handle dietary restrictions?", "Are staff, rentals and cleanup included?"],
  venues: ["What is the rental price on our date?", "How many guests can you hold?", "What is included in the rental?"],
  decorators: ["What would decor for our event cost?", "Do you have a portfolio of similar events?", "Is setup and takedown included?"],
  transportation: ["What vehicles do you have, and how many guests do they seat?", "What do you charge, and for how many hours?", "Is a driver included?"],
};

/** "Are you available on our date?" first, then the category's own. */
export function suggestedQuestions(category: VendorCategory): string[] {
  return ["Are you available on our date?", ...CATEGORY_QUESTIONS[category]];
}

/** What the vendors are told about the event. Stored as inquiries.event_details. */
export type InquiryDetails = {
  eventType: string;
  eventDate: string | null;
  city: string | null;
  venue: string | null;
  guestCount: number | null;
  budget: string | null;
};

/** Prefill a new inquiry from the event, its guest list and its budget. */
export function prefillInquiryDetails(input: {
  eventType: string;
  eventDate: string | null;
  city: string | null;
  venue: string | null;
  guestCount: number;
  /** The category's estimated budget, already formatted (e.g. "CA$800.00"), or null. */
  budget: string | null;
}): InquiryDetails {
  return {
    eventType: input.eventType,
    eventDate: input.eventDate,
    city: input.city,
    venue: input.venue,
    guestCount: input.guestCount > 0 ? input.guestCount : null,
    budget: input.budget,
  };
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .transform((v) => (v === "" ? null : v));

/** Reads a stored event_details value, tolerating missing or odd fields. */
export function readInquiryDetails(value: unknown): InquiryDetails {
  const o = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v : null);
  const count = typeof o.guestCount === "number" && Number.isInteger(o.guestCount) && o.guestCount >= 0 ? o.guestCount : null;
  return {
    eventType: text(o.eventType) ?? "",
    eventDate: text(o.eventDate),
    city: text(o.city),
    venue: text(o.venue),
    guestCount: count,
    budget: text(o.budget),
  };
}

/** The builder's form. Blank questions are dropped. */
export const inquiryDraftSchema = z.object({
  eventType: z.string().trim().min(1, "Say what kind of event it is.").max(80, "Use 80 characters or fewer."),
  eventDate: z
    .string()
    .trim()
    .refine((d) => d === "" || z.iso.date().safeParse(d).success, "Enter a valid date.")
    .transform((d) => (d === "" ? null : d)),
  city: optionalText(100),
  venue: optionalText(150),
  guestCount: z
    .string()
    .trim()
    .refine((v) => v === "" || (/^\d+$/.test(v) && Number(v) <= 10000), "Enter a whole number up to 10,000.")
    .transform((v) => (v === "" ? null : Number(v))),
  budget: optionalText(60),
  notes: z.string().trim().max(INQUIRY_NOTES_MAX_LENGTH, `Use ${INQUIRY_NOTES_MAX_LENGTH.toLocaleString("en-US")} characters or fewer.`),
  questions: z
    .array(z.string())
    .transform((qs) => qs.map((q) => q.trim()).filter((q) => q !== ""))
    .pipe(
      z
        .array(z.string().max(INQUIRY_QUESTION_MAX_LENGTH, `Keep each question to ${INQUIRY_QUESTION_MAX_LENGTH} characters or fewer.`))
        .max(INQUIRY_MAX_QUESTIONS, `Ask up to ${INQUIRY_MAX_QUESTIONS} questions.`),
    ),
});

export type InquiryDraftInput = z.output<typeof inquiryDraftSchema>;

export function draftToDetails(d: InquiryDraftInput): InquiryDetails {
  return { eventType: d.eventType, eventDate: d.eventDate, city: d.city, venue: d.venue, guestCount: d.guestCount, budget: d.budget };
}

/**
 * Checks a file before it's uploaded (after resizing in the browser). The
 * storage bucket enforces the same type and size.
 */
export function attachmentProblem(file: { type: string; size: number }, existingCount: number): string | null {
  if (existingCount >= INQUIRY_MAX_ATTACHMENTS) return `You can add up to ${INQUIRY_MAX_ATTACHMENTS} photos to an inquiry.`;
  if (!(INQUIRY_ATTACHMENT_TYPES as readonly string[]).includes(file.type)) return "Choose a JPG, PNG or WebP image.";
  if (file.size <= 0) return "That image is empty. Please choose another.";
  if (file.size > INQUIRY_MAX_ATTACHMENT_BYTES) return "That image is larger than 5 MB. Please choose a smaller one.";
  return null;
}

/** Messages for create_inquiry's errors. */
export function createInquiryMessage(code: string | undefined): string {
  if (code?.includes("inquiry_mixed_categories")) return "Choose vendors from one category for each inquiry.";
  if (code?.includes("inquiry_vendor_count")) return `Choose between 1 and ${INQUIRY_MAX_VENDORS} vendors.`;
  if (code?.includes("inquiry_vendor_not_found"))
    return "One of those vendors can't be contacted (it may have left the directory or has no email address).";
  if (code?.includes("inquiry_not_allowed")) return "Inquiries need Premium and an event you can edit.";
  return "The inquiry couldn't be created. Please try again.";
}

const longDate = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/**
 * The email link on a vendor's profile (free plan). It opens the user's own
 * email app with a subject and a short message already written: the event,
 * the category's usual questions and their name. Nothing is sent by us.
 * Without an event, it's a plain mailto link.
 */
export function vendorEmailHref(input: {
  email: string;
  vendorName: string;
  category: VendorCategory;
  /** e.g. "Wedding", or the user's own words for "Other". */
  eventType: string | null;
  /** YYYY-MM-DD */
  eventDate: string | null;
  city: string | null;
  senderName: string;
}): string {
  const to = `mailto:${input.email}`;
  if (!input.eventType) return to;
  const kind = input.eventType.replace(/^[A-Z][a-z]/, (m) => m.toLowerCase());
  const date = input.eventDate && z.iso.date().safeParse(input.eventDate).success ? longDate.format(new Date(`${input.eventDate}T00:00:00Z`)) : null;
  const subject = `Inquiry about our ${kind}${date ? ` on ${date}` : ""}`;
  const plans = `We're planning our ${kind}${date ? ` on ${date}` : ""}${input.city ? ` in ${input.city}` : ""} and would love to know more about your services.`;
  const questions = suggestedQuestions(input.category).map((q) => `- ${q}`);
  const name = input.senderName.trim();
  const body = [`Hi ${input.vendorName},`, "", plans, "", "A few questions:", ...questions, "", "Thank you,", ...(name ? [name] : [])].join("\n");
  // encodeURIComponent, not URLSearchParams: some mail apps show "+" instead of spaces.
  return `${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
