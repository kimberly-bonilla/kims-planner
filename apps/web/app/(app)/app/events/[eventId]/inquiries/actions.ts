"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  attachmentProblem,
  createInquiryMessage,
  draftToDetails,
  firstFieldErrors,
  inquiryDraftSchema,
  isAttachmentKind,
  suggestedQuestions,
  type InquiryDraftInput,
  type VendorCategory,
} from "@kims-planner/core";
import { requireUser } from "@/lib/auth";
import { getIsPremium } from "@/lib/billing/premium";
import { READ_ONLY_EVENT_MESSAGE, isEventReadOnly } from "@/lib/event-access";
import type { EventRow } from "@/lib/events";
import type { FormState, SimpleResult } from "@/lib/form-state";
import { INQUIRY_BUCKET, prefillDetailsFor } from "@/lib/inquiries";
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

/** Delete a draft, its photos and its vendor list, then go back to the list. */
export async function deleteDraftInquiry(eventId: string, inquiryId: string): Promise<SimpleResult> {
  const user = await requireUser();
  const failed = { ok: false, message: "That draft couldn't be deleted. Please try again." } as const;
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(inquiryId).success) return failed;
  const problem = await writeProblem(eventId);
  if (problem) return { ok: false, message: problem };

  const supabase = await createClient();
  const folder = `${user.id}/${inquiryId}`;
  const { data: files } = await supabase.storage.from(INQUIRY_BUCKET).list(folder, { limit: 100 });
  const { data, error } = await supabase
    .from("inquiries")
    .delete()
    .eq("id", inquiryId)
    .eq("event_id", eventId)
    .select("id")
    .maybeSingle();
  if (error || !data) return failed;
  // Includes any upload that was never confirmed.
  if (files && files.length > 0) await supabase.storage.from(INQUIRY_BUCKET).remove(files.map((f) => `${folder}/${f.name}`));

  refresh(eventId);
  redirect(`/app/events/${eventId}/inquiries`);
}
