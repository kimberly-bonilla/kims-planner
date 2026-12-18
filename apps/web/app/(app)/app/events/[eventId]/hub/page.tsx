import type { Metadata } from "next";
import Link from "next/link";
import { ConversationList } from "@/components/messages/conversation-list";
import { UpgradePrompt } from "@/components/premium/upgrade-prompt";
import { VendorTabs } from "@/components/vendors/vendor-tabs";
import { getEventAccess } from "@/lib/event-access";
import { getEventOr404 } from "@/lib/events";
import { getConversations } from "@/lib/messages";
import { getSavedVendors } from "@/lib/saved-vendors";

export const metadata: Metadata = { title: "Messages" };

type Params = { params: Promise<{ eventId: string }> };

/**
 * Vendor conversations: each contacted vendor, the email they were sent and
 * their replies (Slice 17), with any files they attached.
 */
export default async function HubPage({ params }: Params) {
  const event = await getEventOr404((await params).eventId);
  const [access, conversations, { vendors }] = await Promise.all([getEventAccess(event.id), getConversations(event.id), getSavedVendors(event.id)]);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-serif text-3xl text-plum md:text-4xl">Messages</h1>
        <p className="text-sm text-plum">Every vendor you&rsquo;ve contacted, what you sent them, and their replies.</p>
      </div>
      <VendorTabs current="hub" eventId={event.id} savedCount={vendors.length} />

      {!access.premium ? (
        <UpgradePrompt
          title="All your vendor conversations in one place"
          description="With Premium, send inquiries from the app and keep every vendor's messages together here."
        />
      ) : conversations.length === 0 ? (
        <div className="flex flex-col items-start gap-2 rounded-lg border border-rosy/40 bg-white p-6 shadow-sm">
          <p className="text-plum">No messages yet.</p>
          <p className="text-sm text-cloak">
            When you send an inquiry, each vendor&rsquo;s conversation shows here.{" "}
            <Link href={`/app/events/${event.id}/inquiries`} className="underline underline-offset-4">
              Go to inquiries
            </Link>
          </p>
        </div>
      ) : (
        <ConversationList conversations={conversations} eventId={event.id} />
      )}
    </div>
  );
}
