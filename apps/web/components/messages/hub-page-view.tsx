import Link from "next/link";
import { filterConversations, hasHubFilters, hubHref, type HubFilters as Filters } from "@kims-planner/core";
import { UpgradePrompt } from "@/components/premium/upgrade-prompt";
import { VendorTabs } from "@/components/vendors/vendor-tabs";
import { openAiSettings } from "@/lib/ai/openai";
import { emailSettings } from "@/lib/email/resend";
import { getEventAccess } from "@/lib/event-access";
import { getConversationSummaries, type ConversationThread } from "@/lib/messages";
import { getSavedVendors } from "@/lib/saved-vendors";
import { HubLayout } from "./hub-layout";

/** The Messages pages: the list, with or without an open conversation. */
export async function HubPageView({ eventId, filters, thread = null }: { eventId: string; filters: Filters; thread?: ConversationThread | null }) {
  const [access, { vendors }] = await Promise.all([getEventAccess(eventId), getSavedVendors(eventId)]);
  // Without Premium, conversations from before stay readable.
  const conversations = await getConversationSummaries(eventId);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-serif text-3xl text-plum md:text-4xl">Messages</h1>
        <p className="text-sm text-plum">Every vendor you&rsquo;ve contacted, what you sent them, and their replies.</p>
      </div>
      <VendorTabs current="hub" eventId={eventId} savedCount={vendors.length} />

      {!access.premium && conversations.length === 0 ? (
        <UpgradePrompt
          title="All your vendor conversations in one place"
          description="With Premium, send inquiries from the app and keep every vendor's messages together here."
        />
      ) : conversations.length === 0 ? (
        <div className="flex flex-col items-start gap-2 rounded-lg border border-rosy/40 bg-white p-6 shadow-sm">
          <p className="text-plum">No messages yet.</p>
          <p className="text-sm text-cloak">
            When you send an inquiry, each vendor&rsquo;s conversation shows here.{" "}
            <Link href={`/app/events/${eventId}/inquiries`} className="underline underline-offset-4">
              Go to inquiries
            </Link>
          </p>
        </div>
      ) : (
        <HubLayout
          eventId={eventId}
          filters={filters}
          conversations={filterConversations(conversations, filters)}
          total={conversations.length}
          categories={[...new Set(conversations.map((c) => c.category))]}
          clearHref={hasHubFilters(filters) ? hubHref(eventId, { category: null, status: null }) : null}
          thread={thread}
          savedVendor={vendors.find((v) => v.id === thread?.comparison?.savedVendorId) ?? null}
          access={{ premium: access.premium, sendingAvailable: emailSettings() !== null, aiAvailable: openAiSettings() !== null }}
        />
      )}
    </div>
  );
}
