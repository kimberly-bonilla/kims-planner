import Link from "next/link";
import { formatUnreadCount } from "@kims-planner/core";

/**
 * The bell in the top bar (NTF-1): opens the notifications page and shows how
 * many are unread. The number is also part of the link's spoken name.
 */
export function NotificationBell({ unread }: { unread: number }) {
  const badge = formatUnreadCount(unread);
  return (
    <Link
      href="/app/notifications"
      className="relative flex size-11 items-center justify-center rounded-full text-plum hover:bg-chablis"
      data-testid="notification-bell"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className="size-6">
        <path
          d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15l1.5-2ZM10 20.5a2 2 0 0 0 4 0"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="sr-only">Notifications{badge ? `, ${unread} unread` : ""}</span>
      {badge && (
        <span
          aria-hidden="true"
          className="absolute right-0.5 top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-plum px-1 text-[0.6875rem] font-medium leading-none text-white tabular-nums lining-nums"
        >
          {badge}
        </span>
      )}
    </Link>
  );
}
