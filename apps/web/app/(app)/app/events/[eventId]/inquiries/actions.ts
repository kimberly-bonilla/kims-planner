"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  EMAIL_BODY_MAX_LENGTH,
  EMAIL_SUBJECT_MAX_LENGTH,
  attachmentProblem,
  buildInquiryPrompt,
  emailDraftSchema,
  inquiryEmailMessage,
  readInquiryDetails,
  sendMessage,
  createInquiryMessage,
  draftToDetails,
  firstFieldErrors,
  inquiryDraftSchema,
  isAttachmentKind,
  suggestedQuestions,
  type InquiryDraftInput,
  type VendorCategory,
} from "@kims-planner/core";
import { AiDraftError, generateInquiryEmail, openAiSettings } from "@/lib/ai/openai";
import { requireUser } from "@/lib/auth";
import { getIsPremium } from "@/lib/billing/premium";
import { READ_ONLY_EVENT_MESSAGE, isEventReadOnly } from "@/lib/event-access";
import type { EventRow } from "@/lib/events";
import type { FormState, SimpleResult } from "@/lib/form-state";
import { INQUIRY_BUCKET, prefillDetailsFor } from "@/lib/inquiries";
import { emailSettings, sendToClaimed, type ClaimedVendor } from "@/lib/inquiry-send";
import { removeMessageFiles } from "@/lib/message-files";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const uuid = z.uuid();
const PREMIUM_MESSAGE = "Contacting vendors from the app is a Premium feature.";

function refresh(eventId: string) {
  revalidatePath(`/app/events/${eventId}/inquiries`, "layout");
}

/** Premium, and an event the user can edit: the same rule as the database. */
async function writeProblem(eventId: string): Promise<string | null> {
  if (!(await getIsPremium())) return PREMIUM_MESSAGE;
  if (await isEventReadOnly(eventId)) return READ_ONLY_EVENT_MESSAGE;
  return null;
}

/**
 * Start an inquiry to the chosen saved vendors (one category), prefilled
 * from the event, then open the builder.
 */
export async function createInquiry(_prev: FormState<{ vendors: string }>, formData: FormData): Promise<FormState<{ vendors: string }>> {
  await requireUser();
  const eventId = String(formData.get("eventId") ?? "");
  const ids = [...new Set(formData.getAll("savedVendorId").map(String))];
  if (!uuid.safeParse(eventId).success || !ids.every((id) => uuid.safeParse(id).success)) {
    return { status: "error", message: createInquiryMessage(undefined) };
  }
  if (ids.length === 0) return { status: "error", message: "Choose at least one vendor to contact." };
  const problem = await writeProblem(eventId);
  if (problem) return { status: "error", message: problem };

  const supabase = await createClient();
  const [{ data: event }, { data: chosen }] = await Promise.all([
    supabase
      .from("events")
      .select("id, name, type, custom_type, event_date, city, venue, currency, created_at, checklist_seeded_at")
      .eq("id", eventId)
      .maybeSingle<EventRow>(),
    supabase
      .from("saved_vendors")
      .select("vendor:vendors(category)")
      .eq("event_id", eventId)
      .in("id", ids)
      .returns<{ vendor: { category: VendorCategory } | null }[]>(),
  ]);
  const category = chosen?.find((row) => row.vendor)?.vendor?.category;
  if (!event || !category) return { status: "error", message: createInquiryMessage("inquiry_vendor_not_found") };

  // The database checks the vendors (this event's, listed, with an email, one category).
  const { data: inquiryId, error } = await supabase.rpc("create_inquiry", {
    target_event_id: eventId,
    saved_vendor_ids: ids,
    details: await prefillDetailsFor(event, category),
    initial_questions: suggestedQuestions(category),
  });
  if (error || typeof inquiryId !== "string") return { status: "error", message: createInquiryMessage(error?.message) };

  refresh(eventId);
  redirect(`/app/events/${eventId}/inquiries/${inquiryId}`);
}

export type DraftValues = {
  eventType: string;
  eventDate: string;
  city: string;
  venue: string;
  guestCount: string;
  budget: string;
  notes: string;
  questions: string;
};

/** Saves the builder's form. Called by autosave, the Save button and (without JavaScript) the form itself. */
export async function saveInquiryDraft(_prev: FormState<DraftValues>, formData: FormData): Promise<FormState<DraftValues>> {
  await requireUser();
  const eventId = String(formData.get("eventId") ?? "");
  const inquiryId = String(formData.get("inquiryId") ?? "");
  const failed = { status: "error", message: "Your draft couldn't be saved. Please try again." } as const;
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(inquiryId).success) return failed;
  const problem = await writeProblem(eventId);
  if (problem) return { status: "error", message: problem };

  const raw = {
    eventType: String(formData.get("eventType") ?? ""),
    eventDate: String(formData.get("eventDate") ?? ""),
    city: String(formData.get("city") ?? ""),
    venue: String(formData.get("venue") ?? ""),
    guestCount: String(formData.get("guestCount") ?? ""),
    budget: String(formData.get("budget") ?? ""),
    notes: String(formData.get("notes") ?? ""),
    questions: formData.getAll("question").map(String),
  };
  const parsed = inquiryDraftSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = firstFieldErrors(parsed.error) as Partial<Record<keyof InquiryDraftInput, string>>;
    return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrors as FormState<DraftValues>["fieldErrors"] };
  }

  const supabase = await createClient();
  // RLS: only drafts, Premium, an event the user can edit.
  const { data, error } = await supabase
    .from("inquiries")
    .update({ event_details: draftToDetails(parsed.data), notes: parsed.data.notes, questions: parsed.data.questions })
    .eq("id", inquiryId)
    .eq("event_id", eventId)
    .select("id")
    .maybeSingle();
  if (error || !data) return failed;

  refresh(eventId);
  return { status: "saved", message: "Draft saved." };
}

export type UploadTicket = { ok: true; path: string; signedUrl: string } | { ok: false; message: string };

/**
 * Step 1 of adding a photo: checks it and returns a one-time upload link
 * for a path the server chooses ({user}/{inquiry}/{random}.jpg). The browser
 * uploads straight to storage, then calls confirmAttachment.
 */
export async function prepareAttachmentUpload(
  eventId: string,
  inquiryId: string,
  file: { type: string; size: number },
): Promise<UploadTicket> {
  const user = await requireUser();
  const failed = { ok: false, message: "That photo couldn't be added. Please try again." } as const;
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(inquiryId).success) return failed;
  const problem = await writeProblem(eventId);
  if (problem) return { ok: false, message: problem };

  const supabase = await createClient();
  const { data: editable } = await supabase.rpc("is_inquiry_editable", { target_inquiry_id: inquiryId });
  if (editable !== true) return failed;
  const { count } = await supabase.from("inquiry_attachments").select("id", { count: "exact", head: true }).eq("inquiry_id", inquiryId);
  const fileProblem = attachmentProblem(file, count ?? 0);
  if (fileProblem) return { ok: false, message: fileProblem };

  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${user.id}/${inquiryId}/${randomUUID()}.${ext}`;
  // Storage policies check the folder and the photo limit too.
  const { data, error } = await supabase.storage.from(INQUIRY_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return failed;
  return { ok: true, path, signedUrl: data.signedUrl };
}

/** Step 2: the file is in storage; record it on the inquiry. */
export async function confirmAttachment(eventId: string, inquiryId: string, path: string, kind: string): Promise<SimpleResult> {
  const user = await requireUser();
  const failed = { ok: false, message: "That photo couldn't be added. Please try again." } as const;
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(inquiryId).success || !isAttachmentKind(kind)) return failed;
  const folder = `${user.id}/${inquiryId}`;
  const name = path.slice(folder.length + 1);
  if (!path.startsWith(`${folder}/`) || !/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(name)) return failed;

  const supabase = await createClient();
  const { data: files } = await supabase.storage.from(INQUIRY_BUCKET).list(folder, { search: name, limit: 1 });
  if (!files?.some((f) => f.name === name)) return failed;

  const { error } = await supabase.from("inquiry_attachments").insert({ inquiry_id: inquiryId, storage_path: path, kind });
  if (error) {
    await supabase.storage.from(INQUIRY_BUCKET).remove([path]);
    if (error.message.includes("inquiry_attachment_limit")) return { ok: false, message: "You can add up to 10 photos to an inquiry." };
    return failed;
  }
  refresh(eventId);
  return { ok: true };
}

export async function removeAttachment(eventId: string, inquiryId: string, attachmentId: string): Promise<SimpleResult> {
  await requireUser();
  const failed = { ok: false, message: "That photo couldn't be removed. Please try again." } as const;
  if (![eventId, inquiryId, attachmentId].every((id) => uuid.safeParse(id).success)) return failed;
  const problem = await writeProblem(eventId);
  if (problem) return { ok: false, message: problem };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("inquiry_attachments")
    .delete()
    .eq("id", attachmentId)
    .eq("inquiry_id", inquiryId)
    .select("storage_path")
    .maybeSingle<{ storage_path: string }>();
  if (error || !data) return failed;
  await supabase.storage.from(INQUIRY_BUCKET).remove([data.storage_path]);

  refresh(eventId);
  return { ok: true };
}

/**
 * Delete an inquiry at any stage, with its photos, vendor list and
 * conversations, then go back to the list. Refused while it's being sent.
 */
export async function deleteInquiry(eventId: string, inquiryId: string): Promise<SimpleResult> {
  const user = await requireUser();
  const failed = { ok: false, message: "That inquiry couldn't be deleted. Please try again." } as const;
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(inquiryId).success) return failed;
  const problem = await writeProblem(eventId);
  if (problem) return { ok: false, message: problem };

  const supabase = await createClient();
  const folder = `${user.id}/${inquiryId}`;
  const { data: files } = await supabase.storage.from(INQUIRY_BUCKET).list(folder, { limit: 100 });
  // The database checks that it's theirs, and returns the vendors' files.
  const { data, error } = await supabase.rpc("delete_inquiry", { target_inquiry_id: inquiryId });
  if (error?.message === "inquiry_sending") {
    return { ok: false, message: "This inquiry is still being sent. Try again in a few minutes." };
  }
  if (error) return failed;
  // Includes any upload that was never confirmed.
  if (files && files.length > 0) await supabase.storage.from(INQUIRY_BUCKET).remove(files.map((f) => `${folder}/${f.name}`));
  await removeMessageFiles(data);

  // The bell is in every page's header, and its notifications may be gone.
  revalidatePath("/app", "layout");
  redirect(`/app/events/${eventId}/inquiries`);
}

export type EmailResult = { ok: true; subject: string; body: string } | { ok: false; code: string; message: string };

const fail = (code: string): EmailResult => ({ ok: false, code, message: inquiryEmailMessage(code) });

/**
 * Write the inquiry email with AI (OUT-4) and save it as the draft. Server
 * only: the OpenAI key never reaches the browser. Uses one of the user's
 * daily AI drafts, given back if the AI call fails.
 */
export async function draftInquiryEmail(eventId: string, inquiryId: string): Promise<EmailResult> {
  const user = await requireUser();
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(inquiryId).success) return fail("inquiry_not_allowed");
  const problem = await writeProblem(eventId);
  if (problem) return { ok: false, code: "inquiry_not_allowed", message: problem };
  const settings = openAiSettings();
  if (!settings) return fail("ai_not_configured");

  const supabase = await createClient();
  const { data: inquiry } = await supabase
    .from("inquiries")
    .select("status, category, event_details, notes, questions, inquiry_attachments(kind)")
    .eq("id", inquiryId)
    .eq("event_id", eventId)
    .maybeSingle<{
      status: string;
      category: VendorCategory;
      event_details: unknown;
      notes: string;
      questions: string[];
      inquiry_attachments: { kind: string }[];
    }>();
  if (!inquiry || inquiry.status !== "draft") return fail("inquiry_not_allowed");

  const { data: allowed, error: quotaError } = await supabase.rpc("use_ai_quota", { usage_kind: "inquiry_draft" });
  if (quotaError) return fail("ai_failed");
  if (allowed !== true) return fail("ai_limit");

  const kinds = inquiry.inquiry_attachments.map((a) => a.kind);
  const prompt = buildInquiryPrompt({
    category: inquiry.category,
    details: readInquiryDetails(inquiry.event_details),
    notes: inquiry.notes,
    questions: inquiry.questions,
    photoCount: kinds.filter((k) => k === "photo").length,
    paletteCount: kinds.filter((k) => k === "palette").length,
    senderName: user.name,
  });

  let draft;
  try {
    draft = await generateInquiryEmail(settings, prompt);
  } catch (e) {
    if (!(e instanceof AiDraftError)) throw e;
    console.error("Inquiry email draft failed:", e.message);
    // Errors shouldn't use up the daily limit.
    await createAdminClient()?.rpc("refund_ai_quota", { target_user_id: user.id, usage_kind: "inquiry_draft" });
    return fail("ai_failed");
  }

  const { data: saved } = await supabase
    .from("inquiries")
    .update({ draft_email_subject: draft.subject, draft_email_body: draft.body })
    .eq("id", inquiryId)
    .eq("event_id", eventId)
    .eq("status", "draft")
    .select("id");
  if (!saved?.length) return fail("inquiry_not_allowed");
  refresh(eventId);
  return { ok: true, subject: draft.subject, body: draft.body };
}

const emailEditSchema = z.object({
  subject: z.string().max(EMAIL_SUBJECT_MAX_LENGTH),
  body: z.string().max(EMAIL_BODY_MAX_LENGTH),
});

/** Autosave the user's edits to the draft email (OUT-5). Empty is allowed while editing. */
export async function saveEmailDraft(eventId: string, inquiryId: string, subject: string, body: string): Promise<SimpleResult> {
  await requireUser();
  const parsed = emailEditSchema.safeParse({ subject, body });
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(inquiryId).success) return { ok: false, message: inquiryEmailMessage("inquiry_not_allowed") };
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "That's too long." };
  const problem = await writeProblem(eventId);
  if (problem) return { ok: false, message: problem };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("inquiries")
    .update({ draft_email_subject: parsed.data.subject, draft_email_body: parsed.data.body })
    .eq("id", inquiryId)
    .eq("event_id", eventId)
    .eq("status", "draft")
    .select("id");
  if (error || !data?.length) return { ok: false, message: inquiryEmailMessage("inquiry_not_allowed") };
  return { ok: true };
}

/**
 * Approve the email the user edited (not the AI's version) and lock the
 * inquiry (OUT-5). Nothing is sent yet.
 */
export async function approveInquiry(eventId: string, inquiryId: string, subject: string, body: string): Promise<SimpleResult> {
  await requireUser();
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(inquiryId).success) return { ok: false, message: inquiryEmailMessage("inquiry_not_allowed") };
  const parsed = emailDraftSchema.safeParse({ subject, body });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? inquiryEmailMessage("inquiry_email_invalid") };
  const problem = await writeProblem(eventId);
  if (problem) return { ok: false, message: problem };

  const supabase = await createClient();
  const { error } = await supabase.rpc("approve_inquiry", {
    target_inquiry_id: inquiryId,
    subject: parsed.data.subject,
    body: parsed.data.body,
  });
  if (error) return { ok: false, message: inquiryEmailMessage(error.message) };
  refresh(eventId);
  return { ok: true };
}

const SEND_CODES = [
  "send_limit_day",
  "send_limit_hour",
  "inquiry_not_approved",
  "inquiry_vendor_count",
  "send_not_retryable",
  "inquiry_not_allowed",
] as const;
const sendError = (message: string | undefined) => sendMessage(SEND_CODES.find((c) => message?.includes(c)));

function refreshSent(eventId: string) {
  refresh(eventId);
  revalidatePath(`/app/events/${eventId}/vendors`);
  revalidatePath(`/app/events/${eventId}/hub`);
}

/** The approved text, and the sender's name, for an inquiry being sent. */
async function approvedEmailFor(eventId: string, inquiryId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("inquiries")
    .select("approved_email_subject, approved_email_body")
    .eq("id", inquiryId)
    .eq("event_id", eventId)
    .maybeSingle<{ approved_email_subject: string | null; approved_email_body: string | null }>();
  if (!data?.approved_email_subject || !data.approved_email_body) return null;
  return { subject: data.approved_email_subject, body: data.approved_email_body };
}

function summary(sent: number, failed: number): SimpleResult {
  if (failed === 0) return { ok: true, message: `Sent to ${sent} ${sent === 1 ? "vendor" : "vendors"}.` };
  if (sent === 0) return { ok: false, message: "The email couldn't be sent. Try again from the list below." };
  return { ok: true, message: `Sent to ${sent} of ${sent + failed} vendors. Retry the others from the list below.` };
}

/**
 * Send the approved inquiry: one email per vendor, each with its own reply
 * address (OUT-6). The database claims every unsent vendor first, so a
 * second click sends nothing, and enforces the daily and hourly limits.
 */
export async function sendInquiry(eventId: string, inquiryId: string): Promise<SimpleResult> {
  const user = await requireUser();
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(inquiryId).success) return { ok: false, message: sendError("inquiry_not_allowed") };
  const problem = await writeProblem(eventId);
  if (problem) return { ok: false, message: problem };
  const settings = emailSettings();
  if (!settings) return { ok: false, message: sendMessage("send_not_configured") };
  const email = await approvedEmailFor(eventId, inquiryId);
  if (!email) return { ok: false, message: sendError("inquiry_not_approved") };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_inquiry_send", { target_inquiry_id: inquiryId });
  const claimed = data as ClaimedVendor[] | null;
  if (error || !claimed) return { ok: false, message: sendError(error?.message) };

  const { sent, failed } = await sendToClaimed(settings, claimed, { id: inquiryId, ...email, senderName: user.name });
  refreshSent(eventId);
  return summary(sent, failed);
}

/** Try one vendor again after a failed send. */
export async function retryVendorSend(eventId: string, inquiryId: string, inquiryVendorId: string): Promise<SimpleResult> {
  const user = await requireUser();
  if (![eventId, inquiryId, inquiryVendorId].every((id) => uuid.safeParse(id).success)) return { ok: false, message: sendError("inquiry_not_allowed") };
  const problem = await writeProblem(eventId);
  if (problem) return { ok: false, message: problem };
  const settings = emailSettings();
  if (!settings) return { ok: false, message: sendMessage("send_not_configured") };
  const email = await approvedEmailFor(eventId, inquiryId);
  if (!email) return { ok: false, message: sendError("send_not_retryable") };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_vendor_retry", { target_inquiry_vendor_id: inquiryVendorId });
  const claimed = data as ClaimedVendor[] | null;
  if (error || !claimed) return { ok: false, message: sendError(error?.message) };

  const { sent, failed } = await sendToClaimed(settings, claimed, { id: inquiryId, ...email, senderName: user.name });
  refreshSent(eventId);
  return summary(sent, failed);
}
