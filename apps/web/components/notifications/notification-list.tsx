"use client";

import { useEffect, useOptimistic, useState, useTransition } from "react";
import { formatRelativeTime, notificationTypeLabel } from "@kims-planner/core";
import { markAllRead, markNotificationRead, openNotification } from "@/app/(app)/app/notifications/actions";
import { Button } from "@/components/ui/button";
import type { Notification } from "@/lib/notifications";
import { cn } from "@/lib/utils";

type Change = { id: string } | { all: true };

/** The notifications page list: open one (marks it read), mark one or all as read. */
export function NotificationList({ notifications, serverNow }: { notifications: Notification[]; serverNow: string }) {
  const [items, markRead] = useOptimistic(notifications, (current, change: Change) =>
    current.map((n) => ("all" in change || n.id === change.id ? { ...n, read_at: n.read_at ?? serverNow } : n)),
  );
  const [, startTransition] = useTransition();
  const [status, setStatus] = useState("");

  // Times are worked out in the browser, in the viewer's own time zone.
  const [clock, setClock] = useState<{ now: Date; timeZone?: string }>({ now: new Date(serverNow), timeZone: "UTC" });
  useEffect(() => {
    const tick = () => setClock({ now: new Date() });
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, []);

  const unread = items.filter((n) => !n.read_at).length;

  const run = (change: Change, action: () => ReturnType<typeof markAllRead>) =>
    startTransition(async () => {
      markRead(change);
      const result = await action();
      setStatus(result.ok ? (result.message ?? "Marked as read.") : result.message);
    });

  if (items.length === 0) {
    return (
      <div className="rounded-lg border border-rosy/40 bg-white p-8 text-center shadow-sm">
        <p className="font-serif text-xl text-plum">You&rsquo;re all caught up</p>
        <p className="mt-2 text-sm text-cloak">RSVP updates, vendor replies and reminders will appear here.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Plum, not cloak: this sits on the pink app background. */}
        <p className="text-sm text-plum" data-testid="unread-summary">
          {unread === 0 ? "No unread notifications" : unread === 1 ? "1 unread" : `${unread} unread`}
        </p>
        {unread > 0 && (
          <Button variant="outline" onClick={() => run({ all: true }, markAllRead)}>
            Mark all as read
          </Button>
        )}
      </div>

      <ul aria-label="Notifications" className="flex flex-col overflow-hidden rounded-lg border border-rosy/40 bg-white shadow-sm">
        {items.map((n) => {
          const isUnread = !n.read_at;
          return (
            <li key={n.id} className={cn("flex items-start gap-2 border-b border-rosy/30 last:border-b-0", isUnread && "bg-ivory")}>
              <form action={openNotification.bind(null, n.id)} className="min-w-0 flex-1">
                <button type="submit" className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-chablis/60">
                  <span
                    aria-hidden="true"
                    className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", isUnread ? "bg-plum" : "bg-transparent")}
                  />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    {isUnread && <span className="sr-only">Unread: </span>}
                    <span className={cn("break-words text-sm text-plum", isUnread && "font-semibold")}>{n.title}</span>
                    {n.body && <span className="break-words text-sm text-cloak">{n.body}</span>}
                    <span className="text-xs text-cloak">
                      {notificationTypeLabel(n.type)} ·{" "}
                      <time dateTime={n.created_at} suppressHydrationWarning>
                        {formatRelativeTime(n.created_at, clock.now, clock.timeZone)}
                      </time>
                    </span>
                  </span>
                </button>
              </form>
              {isUnread && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="my-2 mr-2 h-11 shrink-0 text-xs"
                  // Starts with the visible text (WCAG 2.5.3). An sr-only span gave
                  // "Mark read : …" with a stray space in Chromium.
                  aria-label={`Mark read: ${n.title}`}
                  onClick={() => run({ id: n.id }, () => markNotificationRead(n.id))}
                >
                  Mark read
                </Button>
              )}
            </li>
          );
        })}
      </ul>

      <p role="status" className="sr-only">
        {status}
      </p>
    </div>
  );
}
