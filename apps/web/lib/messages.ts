import "server-only";
import { cache } from "react";
import type { VendorCategory } from "@kims-planner/core";
import { createClient } from "@/lib/supabase/server";

export type Message = {
  id: string;
  direction: "outbound" | "inbound";
  from: string;
  to: string;
  subject: string;
  body: string;
  at: string;
};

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
  messages: { id: string; direction: Message["direction"]; from_email: string; to_email: string; subject: string; body_text: string; sent_or_received_at: string }[];
};

/** The event's vendor conversations (one per contacted vendor), newest activity first. */
export const getConversations = cache(async (eventId: string): Promise<Conversation[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("inquiry_vendors")
    .select(
      "id, inquiry_id, vendor_name, saved_vendor:saved_vendors(vendor:vendors(business_name)), inquiry:inquiries!inner(event_id, category), messages!inner(id, direction, from_email, to_email, subject, body_text, sent_or_received_at)",
    )
    .eq("inquiry.event_id", eventId)
    .returns<Row[]>();
  if (error) throw new Error(`Could not load messages: ${error.message}`);
  return (data ?? [])
    .map((row) => {
      const messages = row.messages
        .map((m) => ({ id: m.id, direction: m.direction, from: m.from_email, to: m.to_email, subject: m.subject, body: m.body_text, at: m.sent_or_received_at }))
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
