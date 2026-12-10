/** In-app notifications (NTF-1). Matches the notification_type enum in the database. */
export const NOTIFICATION_TYPES = [
  "vendor_reply",
  "appointment_upcoming",
  "rsvp_update",
  "budget_reminder",
  "task_due",
  "event_reminder",
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

const TYPE_LABELS: Record<NotificationType, string> = {
  vendor_reply: "Vendor reply",
  appointment_upcoming: "Upcoming appointment",
  rsvp_update: "RSVP update",
  budget_reminder: "Budget reminder",
  task_due: "Task due",
  event_reminder: "Event reminder",
};

export function notificationTypeLabel(type: string): string {
  return TYPE_LABELS[type as NotificationType] ?? "Notification";
}

/**
 * True for a path inside the signed-in app ("/app" or "/app/…"). Notification
 * links are only followed when this holds, so a bad row can never send someone
 * to another site. The database enforces the same rule.
 */
export function isSafeAppLink(link: string | null | undefined): link is string {
  return typeof link === "string" && /^\/app(\/|$)/.test(link) && !/[\s\\]/.test(link);
}

/** The bell's badge: "1" … "99", then "99+". Empty when there's nothing unread. */
export function formatUnreadCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "";
  return count > 99 ? "99+" : String(Math.floor(count));
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * "Just now", "5 minutes ago", "3 hours ago", "Yesterday", "4 days ago", then
 * a date ("Dec 3", or "Dec 3, 2025" in another year). `timeZone` decides what
 * "yesterday" and the date mean; the browser's own zone when left out.
 */
export function formatRelativeTime(then: Date | string, now: Date, timeZone?: string): string {
  const t = typeof then === "string" ? new Date(then) : then;
  if (Number.isNaN(t.getTime())) return "";
  const diff = now.getTime() - t.getTime();

  // A clock slightly ahead of ours still reads as "just now".
  if (diff < MINUTE) return "Just now";
  if (diff < HOUR) {
    const m = Math.floor(diff / MINUTE);
    return m === 1 ? "1 minute ago" : `${m} minutes ago`;
  }

  const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const calendarDays = Math.round((Date.parse(dayKey(now)) - Date.parse(dayKey(t))) / DAY);

  if (calendarDays === 0) {
    const h = Math.floor(diff / HOUR);
    return h === 1 ? "1 hour ago" : `${h} hours ago`;
  }
  if (calendarDays === 1) return "Yesterday";
  if (calendarDays < 7) return `${calendarDays} days ago`;

  const sameYear = dayKey(now).slice(0, 4) === dayKey(t).slice(0, 4);
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(t);
}
