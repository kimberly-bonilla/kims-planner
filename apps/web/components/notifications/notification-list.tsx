"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { formatRelativeTime, notificationTypeLabel } from "@kims-planner/core";
import {
  deleteNotification,
  deleteReadNotifications,
  markAllRead,
  markNotificationRead,
  openNotification,
} from "@/app/(app)/app/notifications/actions";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import type { SimpleResult } from "@/lib/form-state";
import type { Notification } from "@/lib/notifications";
import { cn } from "@/lib/utils";

type Change =
  | { type: "read"; id: string }
  | { type: "readAll" }
  | { type: "delete"; id: string }
  | { type: "deleteRead" };

/**
 * The notifications page list: open one (marks it read), mark one or all as
 * read, delete one, or delete every read one (after confirming).
 */
export function NotificationList({ notifications, serverNow }: { notifications: Notification[]; serverNow: string }) {
  const [items, apply] = useOptimistic(notifications, (current, change: Change) => {
    switch (change.type) {
      case "read":
        return current.map((n) => (n.id === change.id ? { ...n, read_at: n.read_at ?? serverNow } : n));
      case "readAll":
        return current.map((n) => ({ ...n, read_at: n.read_at ?? serverNow }));
      case "delete":
        return current.filter((n) => n.id !== change.id);
      case "deleteRead":
        return current.filter((n) => !n.read_at);
    }
  });
  const [, startTransition] = useTransition();
  const [status, setStatus] = useState("");
  const [confirmingClear, setConfirmingClear] = useState(false);
  // After a deleted row disappears, focus moves here instead of being lost.
  const topRef = useRef<HTMLDivElement>(null);

  // Times are worked out in the browser, in the viewer's own time zone.
  const [clock, setClock] = useState<{ now: Date; timeZone?: string }>({ now: new Date(serverNow), timeZone: "UTC" });
  useEffect(() => {
    const tick = () => setClock({ now: new Date() });
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, []);

  const unread = items.filter((n) => !n.read_at).length;
  const read = items.length - unread;

  const run = (change: Change, action: () => Promise<SimpleResult>, fallback: string) =>
    startTransition(async () => {
      apply(change);
      const result = await action();
      setStatus(result.ok ? (result.message ?? fallback) : result.message);
    });

  const remove = (n: Notification) => {
    topRef.current?.focus();
    run({ type: "delete", id: n.id }, () => deleteNotification(n.id), "Notification deleted.");
  };

  const announcement = (
    <p role="status" className="sr-only">
      {status}
    </p>
  );

  if (items.length === 0) {
    return (
      <div ref={topRef} tabIndex={-1} className="rounded-lg border border-rosy/40 bg-white p-8 text-center shadow-sm outline-none">
        <p className="font-serif text-xl text-plum">You&rsquo;re all caught up</p>
        <p className="mt-2 text-sm text-cloak">RSVP updates, vendor replies and reminders will appear here.</p>
        {announcement}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div ref={topRef} tabIndex={-1} className="flex flex-wrap items-center justify-between gap-3 outline-none">
        {/* Plum, not cloak: this sits on the pink app background. */}
        <p className="text-sm text-plum" data-testid="unread-summary">
          {unread === 0 ? "No unread notifications" : unread === 1 ? "1 unread" : `${unread} unread`}
        </p>
        <div className="flex flex-wrap gap-2">
          {unread > 0 && (
            <Button variant="outline" onClick={() => run({ type: "readAll" }, markAllRead, "All notifications marked as read.")}>
              Mark all as read
            </Button>
          )}
          {read > 0 && (
            <Button variant="outline" onClick={() => setConfirmingClear(true)}>
              Delete read
            </Button>
          )}
        </div>
      </div>

      <ul aria-label="Notifications" className="flex flex-col overflow-hidden rounded-lg border border-rosy/40 bg-white shadow-sm">
        {items.map((n) => {
          const isUnread = !n.read_at;
          return (
            <li key={n.id} className={cn("flex items-start gap-1 border-b border-rosy/30 last:border-b-0", isUnread && "bg-ivory")}>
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
              <div className="my-2 mr-2 flex shrink-0 items-center">
                {isUnread && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-11 text-xs"
                    // Starts with the visible text (WCAG 2.5.3). An sr-only span gave
                    // "Mark read : …" with a stray space in Chromium.
                    aria-label={`Mark read: ${n.title}`}
                    onClick={() => run({ type: "read", id: n.id }, () => markNotificationRead(n.id), "Marked as read.")}
                  >
                    Mark read
                  </Button>
                )}
                {/* One tap, no "are you sure": a notification is a copy of something that lives elsewhere. */}
                <Button variant="ghost" size="icon" aria-label={`Delete: ${n.title}`} onClick={() => remove(n)}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className="size-5">
                    <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10.5 10.5v5.5M13.5 10.5v5.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      {announcement}

      <ConfirmDeleteDialog
        open={confirmingClear}
        title="Delete read notifications?"
        description={`This deletes ${read === 1 ? "1 notification" : `${read} notifications`} you've already read. Unread ones are kept. This can't be undone.`}
        confirmLabel="Delete read"
        onConfirm={async () => {
          apply({ type: "deleteRead" });
          const result = await deleteReadNotifications();
          setStatus(result.ok ? (result.message ?? "Read notifications deleted.") : result.message);
          if (result.ok) topRef.current?.focus();
          return result;
        }}
        onClose={() => setConfirmingClear(false)}
      />
    </div>
  );
}
