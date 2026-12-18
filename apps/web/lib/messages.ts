import "server-only";
import { cache } from "react";
import type { VendorCategory } from "@kims-planner/core";
import { createClient } from "@/lib/supabase/server";
import { MESSAGE_BUCKET } from "@/lib/vendor-replies";

export type MessageFile = { id: string; name: string; size: number; url: string | null };

export type Message = {
  id: string;
  direction: "outbound" | "inbound";
  from: string;
  fromName: string | null;
  to: string;
  subject: string;
  body: string;
  at: string;
  files: MessageFile[];
};

/** Links to vendors' files work for this long after the page loads. */
const FILE_LINK_SECONDS = 60 * 60;

export type Conversation = {
  id: string;
  inquiryId: string;
  vendorName: string;
  category: VendorCategory;
  messages: Message[];
  lastAt: string;
};

type Row = {
  id: string;
  inquiry_id: string;
  vendor_name: string | null;
  saved_vendor: { vendor: { business_name: string } | null } | null;
  inquiry: { event_id: string; category: VendorCategory };
  messages: {
    id: string;
    direction: Message["direction"];
    from_email: string;
    from_name: string | null;
    to_email: string;
    subject: string;
    body_text: string;
    sent_or_received_at: string;
    message_attachments: { id: string; filename: string; size_bytes: number; storage_path: string }[];
  }[];
};

/** The event's vendor conversations (one per contacted vendor), newest activity first. */
export const getConversations = cache(async (eventId: string): Promise<Conversation[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("inquiry_vendors")
    .select(
      "id, inquiry_id, vendor_name, saved_vendor:saved_vendors(vendor:vendors(business_name)), inquiry:inquiries!inner(event_id, category), messages!inner(id, direction, from_email, from_name, to_email, subject, body_text, sent_or_received_at, message_attachments(id, filename, size_bytes, storage_path))",
    )
    .eq("inquiry.event_id", eventId)
    .returns<Row[]>();
  if (error) throw new Error(`Could not load messages: ${error.message}`);

  // One batch of short-lived links for every file on the page (the bucket is private).
  const paths = (data ?? []).flatMap((row) => row.messages.flatMap((m) => m.message_attachments.map((a) => a.storage_path)));
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed } = await supabase.storage.from(MESSAGE_BUCKET).createSignedUrls(paths, FILE_LINK_SECONDS, { download: true });
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }

  return (data ?? [])
    .map((row) => {
      const messages = row.messages
        .map((m) => ({
          id: m.id,
          direction: m.direction,
          from: m.from_email,
          fromName: m.from_name,
          to: m.to_email,
          subject: m.subject,
          body: m.body_text,
          at: m.sent_or_received_at,
          // Stored as 1-…, 2-…: keep the order the vendor attached them in.
          files: [...m.message_attachments]
            .sort((x, y) => x.storage_path.localeCompare(y.storage_path, undefined, { numeric: true }))
            .map((x) => ({ id: x.id, name: x.filename, size: x.size_bytes, url: urls.get(x.storage_path) ?? null })),
        }))
        .sort((a, b) => a.at.localeCompare(b.at));
      return {
        id: row.id,
        inquiryId: row.inquiry_id,
        vendorName: row.vendor_name ?? row.saved_vendor?.vendor?.business_name ?? "Vendor",
        category: row.inquiry.category,
        messages,
        lastAt: messages.at(-1)!.at,
      };
    })
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
});
