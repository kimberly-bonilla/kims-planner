import { EventReadOnlyProvider } from "@/components/events/event-read-only";
import { ReadOnlyBanner } from "@/components/events/read-only-banner";
import { getEventAccess } from "@/lib/event-access";
import { getEventOr404, getMyEvents } from "@/lib/events";

type Props = { children: React.ReactNode; params: Promise<{ eventId: string }> };

/**
 * Every page of one event. Without Premium, a user's extra events are
 * read-only (Slice 13b): this shows the banner and tells the pages to hide
 * their editing controls. The database refuses the changes either way.
 */
export default async function EventLayout({ children, params }: Props) {
  const event = await getEventOr404((await params).eventId);
  const [access, events] = await Promise.all([getEventAccess(event.id), getMyEvents()]);
  const kept = events.find((e) => e.id === access.keptEventId);

  return (
    <EventReadOnlyProvider readOnly={!access.editable}>
      {!access.editable && (
        <ReadOnlyBanner
          eventId={event.id}
          eventName={event.name}
          keptEvent={kept ? { id: kept.id, name: kept.name } : null}
          changeAvailableOn={access.changeAvailableOn}
        />
      )}
      {children}
    </EventReadOnlyProvider>
  );
}
