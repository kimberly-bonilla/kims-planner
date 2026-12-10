import type { Metadata } from "next";
import { NotificationList } from "@/components/notifications/notification-list";
import { getNotifications } from "@/lib/notifications";

export const metadata: Metadata = { title: "Notifications" };

/** Notifications (NTF-1): the latest 50, newest first. */
export default async function NotificationsPage() {
  const notifications = await getNotifications();
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <h1 className="font-serif text-3xl text-plum md:text-4xl">Notifications</h1>
      <NotificationList notifications={notifications} serverNow={new Date().toISOString()} />
    </div>
  );
}
