import type { ConversationThread } from "@/lib/messages";
import { cn } from "@/lib/utils";
import { DeleteConversationButton } from "./delete-conversation-button";
import { LocalTime } from "./local-time";
import { MarkRead } from "./mark-read";
import { VendorHeader } from "./vendor-header";

const fileSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** One vendor's conversation, oldest message first, with the files they sent. */
export function ThreadView({ thread, eventId }: { thread: ConversationThread; eventId: string }) {
  return (
    <section aria-labelledby="thread-heading" className="rounded-lg border border-rosy/40 bg-white shadow-sm">
      <MarkRead conversationId={thread.id} upTo={thread.readUpTo} />
      <VendorHeader thread={thread} eventId={eventId} />
      <ol className="flex flex-col gap-3 p-4 sm:p-6" aria-label={`Messages with ${thread.vendorName}`}>
        {thread.messages.map((m) => (
          <li
            key={m.id}
            className={cn("min-w-0 max-w-full rounded-lg p-4 text-plum sm:max-w-[85%]", m.direction === "outbound" ? "self-end bg-chablis" : "self-start bg-ivory")}
          >
            <p className="text-xs">
              {m.direction === "outbound" ? "You" : (m.fromName ?? thread.vendorName)} · <LocalTime iso={m.at} />
            </p>
            <p className="mt-1 break-words font-medium">{m.subject}</p>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm">{m.body}</p>
            {m.files.length > 0 && (
              <ul className="mt-3 flex flex-col gap-1 text-sm" aria-label="Attached files">
                {m.files.map((f) => (
                  <li key={f.id}>
                    {f.url ? (
                      <a href={f.url} className="inline-flex min-h-11 items-center break-all underline underline-offset-4">
                        {f.name} ({fileSize(f.size)})
                      </a>
                    ) : (
                      <span className="break-all">
                        {f.name} ({fileSize(f.size)})
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
      <div className="flex justify-end border-t border-rosy/30 p-4 sm:px-6">
        <DeleteConversationButton eventId={eventId} conversationId={thread.id} vendorName={thread.vendorName} />
      </div>
    </section>
  );
}
