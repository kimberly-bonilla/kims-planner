import { AppShell } from "@/components/app-shell/app-shell";
import { EventSwitcher } from "@/components/events/event-switcher";
import { isAdmin, requireUser } from "@/lib/auth";
import { getIsPremium } from "@/lib/billing/premium";
import { getMyEvents, pickCurrentEvent } from "@/lib/events";
import { getUnreadCount } from "@/lib/notifications";

// Private, per-user pages: never prerender or cache.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [user, events, admin, unreadCount, premium] = await Promise.all([
    requireUser(),
    getMyEvents(),
    isAdmin(),
    getUnreadCount(),
    getIsPremium(),
  ]);
  const current = pickCurrentEvent(events, user.activeEventId);
  return (
    <AppShell
      user={{ name: user.name, email: user.email, isAdmin: admin, isPremium: premium }}
      nav={{ eventIds: events.map((e) => e.id), fallbackEventId: current?.id ?? null, isAdmin: admin }}
      unreadCount={unreadCount}
      eventSwitcher={
        current && (events.length > 1 || premium) ? (
          <EventSwitcher events={events.map((e) => ({ id: e.id, name: e.name }))} fallbackEventId={current.id} />
        ) : null
      }
    >
      {children}
    </AppShell>
  );
}
