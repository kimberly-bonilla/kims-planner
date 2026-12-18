import Link from "next/link";
import { vendorCategoryLabel } from "@kims-planner/core";
import type { Conversation } from "@/lib/messages";

const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const fileSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** Each vendor conversation, with the emails sent and the vendor's replies and files. */
export function ConversationList({ conversations, eventId }: { conversations: Conversation[]; eventId: string }) {
  return (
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
                  {last.direction === "outbound" ? "Sent" : "Replied"} {when.format(new Date(last.at))}
                </span>
              </summary>
              <ol className="flex flex-col gap-3 border-t border-rosy/30 p-4" aria-label={`Messages with ${c.vendorName}`}>
                {c.messages.map((m) => (
                  <li
                    key={m.id}
                    className={m.direction === "outbound" ? "self-end rounded-lg bg-chablis p-4 text-plum sm:max-w-[85%]" : "self-start rounded-lg bg-ivory p-4 text-plum sm:max-w-[85%]"}
                  >
                    <p className="text-xs text-plum">
                      {m.direction === "outbound" ? "You" : (m.fromName ?? c.vendorName)} · {when.format(new Date(m.at))}
                    </p>
                    <p className="mt-1 font-medium">{m.subject}</p>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm">{m.body}</p>
                    {m.files.length > 0 && (
                      <ul className="mt-3 flex flex-col gap-1 text-sm" aria-label="Attached files">
                        {m.files.map((f) => (
                          <li key={f.id}>
                            {f.url ? (
                              <a href={f.url} className="inline-flex min-h-11 items-center break-all text-plum underline underline-offset-4">
                                {f.name} ({fileSize(f.size)})
                              </a>
                            ) : (
                              <span>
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
              <p className="border-t border-rosy/30 p-4 text-sm">
                <Link href={`/app/events/${eventId}/inquiries/${c.inquiryId}`} className="text-plum underline underline-offset-4">
                  Open the inquiry
                </Link>
              </p>
            </details>
          </li>
        );
      })}
    </ul>
  );
}
