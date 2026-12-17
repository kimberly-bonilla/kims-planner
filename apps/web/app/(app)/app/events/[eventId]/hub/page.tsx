import type { Metadata } from "next";
import Link from "next/link";
import { vendorCategoryLabel } from "@kims-planner/core";
import { UpgradePrompt } from "@/components/premium/upgrade-prompt";
import { VendorTabs } from "@/components/vendors/vendor-tabs";
import { getEventAccess } from "@/lib/event-access";
import { getEventOr404 } from "@/lib/events";
import { getConversations } from "@/lib/messages";
import { getSavedVendors } from "@/lib/saved-vendors";

export const metadata: Metadata = { title: "Messages" };

type Params = { params: Promise<{ eventId: string }> };

const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * Vendor conversations, first version (Slice 16): each contacted vendor
 * and the email they were sent. Replies arrive in Slice 17.
 */
export default async function HubPage({ params }: Params) {
  const event = await getEventOr404((await params).eventId);
  const [access, conversations, { vendors }] = await Promise.all([getEventAccess(event.id), getConversations(event.id), getSavedVendors(event.id)]);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-serif text-3xl text-plum md:text-4xl">Messages</h1>
        <p className="text-sm text-plum">Every vendor you&rsquo;ve contacted, and what you sent them.</p>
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
        <ul className="flex flex-col gap-3" aria-label="Conversations">
          {conversations.map((c) => {
            const last = c.messages.at(-1)!;
            return (
              <li key={c.id}>
                <details className="group rounded-lg border border-rosy/40 bg-white shadow-sm">
                  <summary className="flex min-h-11 cursor-pointer list-none flex-col gap-1 p-4 hover:bg-ivory sm:flex-row sm:items-center sm:justify-between">
                    <span className="flex flex-col gap-0.5">
                      <span className="font-medium text-plum">{c.vendorName}</span>
                      <span className="text-sm text-cloak">
                        {vendorCategoryLabel(c.category, "singular")} · {last.subject}
                      </span>
                    </span>
                    <span className="text-sm text-cloak tabular-nums">
                      {last.direction === "outbound" ? "Sent" : "Received"} {when.format(new Date(last.at))}
                    </span>
                  </summary>
                  <ol className="flex flex-col gap-3 border-t border-rosy/30 p-4" aria-label={`Messages with ${c.vendorName}`}>
                    {c.messages.map((m) => (
                      <li
                        key={m.id}
                        className={m.direction === "outbound" ? "self-end rounded-lg bg-chablis p-4 text-plum sm:max-w-[85%]" : "self-start rounded-lg bg-ivory p-4 text-plum sm:max-w-[85%]"}
                      >
                        <p className="text-xs text-cloak">
                          {m.direction === "outbound" ? "You" : c.vendorName} · {when.format(new Date(m.at))}
                        </p>
                        <p className="mt-1 font-medium">{m.subject}</p>
                        <p className="mt-2 whitespace-pre-wrap break-words text-sm">{m.body}</p>
                      </li>
                    ))}
                  </ol>
                  <p className="border-t border-rosy/30 p-4 text-sm">
                    <Link href={`/app/events/${event.id}/inquiries/${c.inquiryId}`} className="text-plum underline underline-offset-4">
                      Open the inquiry
                    </Link>
                  </p>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
