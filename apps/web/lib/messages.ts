import "server-only";
import { cache } from "react";
import { z } from "zod";
import { EMPTY_COMPARISON_NOTES, replyRecipient, type ComparisonNotes, type VendorCategory, type VendorStatus } from "@kims-planner/core";
import { createClient } from "@/lib/supabase/server";
import { MESSAGE_BUCKET } from "@/lib/vendor-replies";

export type MessageFile = { id: string; name: string; size: number; url: string | null };

export type Delivery = "sending" | "sent" | "failed";

export type Message = {
  id: string;
  direction: "outbound" | "inbound";
  fromName: string | null;
  subject: string;
  body: string;
  at: string;
  /** Replies from the app are saved before they're sent, so one can still be on its way or have failed. */
  delivery: Delivery;
  /** Failed, or stuck sending for over 10 minutes. */
  canRetry: boolean;
  files: MessageFile[];
};

/** One line of the conversation list. */
export type ConversationSummary = {
  id: string;
  /** null once the vendor is removed from My vendors. */
  savedVendorId: string | null;
  vendorName: string;
  category: VendorCategory;
  /** null once the vendor is removed from My vendors. */
  status: VendorStatus | null;
  lastDirection: Message["direction"];
  lastSubject: string;
  lastPreview: string;
  lastAt: string;
  lastDelivery: Delivery;
  unreadCount: number;
  /** Sent and received, not counting replies that failed. */
  messageCount: number;
  lastReplyAt: string | null;
};

/** An open conversation: the vendor's details and every message, oldest first. */
export type ConversationThread = {
  id: string;
  inquiryId: string;
  vendorName: string;
  category: VendorCategory;
  status: VendorStatus | null;
  /** The directory profile; null when the vendor is no longer listed or saved. */
  vendorId: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  /** The address a reply goes to. */
  replyTo: string | null;
  /** What the user wrote to compare this vendor; null once it's removed from My vendors. */
  comparison: { savedVendorId: string; notes: ComparisonNotes } | null;
  messages: Message[];
  /** When the newest message here was saved: reading marks everything up to it. */
  readUpTo: string;
};

/** Links to vendors' files work for this long after the page loads. */
const FILE_LINK_SECONDS = 60 * 60;
/** Same as start_hub_reply_retry in the database. */
const STUCK_AFTER_MS = 10 * 60 * 1000;

type SummaryRow = {
  id: string;
  saved_vendor_id: string | null;
  vendor_name: string;
  category: VendorCategory;
  status: VendorStatus | null;
  last_direction: Message["direction"];
  last_subject: string;
  last_preview: string;
  last_at: string;
  last_send_status: Delivery;
  unread_count: number;
  message_count: number;
  last_reply_at: string | null;
};

/** The event's vendor conversations across all its inquiries, newest activity first. */
export const getConversationSummaries = cache(async (eventId: string): Promise<ConversationSummary[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("conversation_summaries")
    .select("id, saved_vendor_id, vendor_name, category, status, last_direction, last_subject, last_preview, last_at, last_send_status, unread_count, message_count, last_reply_at")
    .eq("event_id", eventId)
    .order("last_at", { ascending: false })
    .order("id")
    .returns<SummaryRow[]>();
  if (error) throw new Error(`Could not load conversations: ${error.message}`);
  return (data ?? []).map((row) => ({
    id: row.id,
    savedVendorId: row.saved_vendor_id,
    vendorName: row.vendor_name,
    category: row.category,
    status: row.status,
    lastDirection: row.last_direction,
    lastSubject: row.last_subject,
    lastPreview: row.last_preview,
    lastAt: row.last_at,
    lastDelivery: row.last_send_status,
    unreadCount: row.unread_count,
    messageCount: row.message_count,
    lastReplyAt: row.last_reply_at,
  }));
});

type ThreadRow = {
  id: string;
  inquiry_id: string;
  vendor_name: string | null;
  vendor_email: string | null;
  saved_vendor: {
    id: string;
    status: VendorStatus;
    comparison_notes: ComparisonNotes | null;
    // null when the vendor has since been hidden or deleted (RLS / foreign key).
    vendor: { id: string; business_name: string; contact_email: string | null; phone: string | null; website: string | null } | null;
  } | null;
  inquiry: { event_id: string; category: VendorCategory };
  messages: {
    id: string;
    direction: Message["direction"];
    from_name: string | null;
    from_email: string;
    send_status: Delivery;
    claimed_at: string | null;
    subject: string;
    body_text: string;
    sent_or_received_at: string;
    created_at: string;
    message_attachments: { id: string; filename: string; size_bytes: number; storage_path: string }[];
  }[];
};

/** One conversation in this event, or null when it doesn't exist or isn't the user's. */
export const getConversationThread = cache(async (eventId: string, id: string): Promise<ConversationThread | null> => {
  if (!z.uuid().safeParse(id).success) return null;
  const supabase = await createClient();
  const { data: row, error } = await supabase
    .from("inquiry_vendors")
    .select(
      "id, inquiry_id, vendor_name, vendor_email, saved_vendor:saved_vendors(id, status, comparison_notes(price, availability, services, notes), vendor:vendors(id, business_name, contact_email, phone, website)), inquiry:inquiries!inner(event_id, category), messages!inner(id, direction, from_name, from_email, send_status, claimed_at, subject, body_text, sent_or_received_at, created_at, message_attachments(id, filename, size_bytes, storage_path))",
    )
    .eq("id", id)
    .eq("inquiry.event_id", eventId)
    .maybeSingle<ThreadRow>();
  if (error) throw new Error(`Could not load the conversation: ${error.message}`);
  if (!row || row.messages.length === 0) return null;

  // One batch of short-lived links for every file in the thread (the bucket is private).
  const paths = row.messages.flatMap((m) => m.message_attachments.map((a) => a.storage_path));
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed } = await supabase.storage.from(MESSAGE_BUCKET).createSignedUrls(paths, FILE_LINK_SECONDS, { download: true });
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }

  // Database timestamps share one format, so they sort as text (and keep their microseconds).
  const messages = [...row.messages].sort(
    (a, b) => a.sent_or_received_at.localeCompare(b.sent_or_received_at) || a.created_at.localeCompare(b.created_at),
  );
  const vendor = row.saved_vendor?.vendor ?? null;
  const lastInbound = messages.findLast((m) => m.direction === "inbound");
  const stuckBefore = Date.now() - STUCK_AFTER_MS;
  return {
    id: row.id,
    inquiryId: row.inquiry_id,
    vendorName: row.vendor_name ?? vendor?.business_name ?? "Vendor",
    category: row.inquiry.category,
    status: row.saved_vendor?.status ?? null,
    vendorId: vendor?.id ?? null,
    // Without a listing, the address the inquiry went to.
    email: vendor?.contact_email ?? row.vendor_email,
    phone: vendor?.phone ?? null,
    website: vendor?.website ?? null,
    replyTo: replyRecipient(lastInbound?.from_email ?? null, row.vendor_email),
    comparison: row.saved_vendor && { savedVendorId: row.saved_vendor.id, notes: row.saved_vendor.comparison_notes ?? EMPTY_COMPARISON_NOTES },
    messages: messages.map((m) => ({
      id: m.id,
      direction: m.direction,
      fromName: m.from_name,
      subject: m.subject,
      body: m.body_text,
      at: m.sent_or_received_at,
      delivery: m.send_status,
      canRetry: m.send_status === "failed" || (m.send_status === "sending" && m.claimed_at !== null && Date.parse(m.claimed_at) < stuckBefore),
      // Stored as 1-…, 2-…: keep the order the vendor attached them in.
      files: [...m.message_attachments]
        .sort((x, y) => x.storage_path.localeCompare(y.storage_path, undefined, { numeric: true }))
        .map((x) => ({ id: x.id, name: x.filename, size: x.size_bytes, url: urls.get(x.storage_path) ?? null })),
    })),
    readUpTo: messages.reduce((latest, m) => (m.created_at > latest ? m.created_at : latest), messages[0]!.created_at),
  };
});
