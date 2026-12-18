import { after } from "next/server";
import { handleInboundWebhook } from "@/lib/email/inbound-webhook";
import { receivingSettings } from "@/lib/email/resend";
import { createAdminClient } from "@/lib/supabase/admin";
import { inboundDeps } from "@/lib/vendor-replies";

export const dynamic = "force-dynamic";
// Room for downloading and storing a reply's attachments after answering.
export const maxDuration = 60;

/** Resend → vendor replies (Slice 17). Set up in docs/email-setup.md. */
export async function POST(request: Request) {
  const settings = receivingSettings();
  const admin = createAdminClient();
  if (!settings || !admin) {
    return Response.json({ error: "Receiving email is not set up" }, { status: 503 });
  }
  // The raw body: the signature is computed over the exact bytes Resend sent.
  return handleInboundWebhook(
    await request.text(),
    {
      id: request.headers.get("svix-id"),
      timestamp: request.headers.get("svix-timestamp"),
      signature: request.headers.get("svix-signature"),
    },
    inboundDeps(admin, settings, (task) => after(task)),
  );
}
