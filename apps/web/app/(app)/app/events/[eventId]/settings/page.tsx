import type { Metadata } from "next";
import { eventToFormValues } from "@kims-planner/core";
import { EventForm } from "@/components/events/event-form";
import { ConfirmedVendorsCard } from "@/components/vendors/confirmed-vendors-card";
import { Card } from "@/components/ui/card";
import { getEventAccess } from "@/lib/event-access";
import { getEventOr404 } from "@/lib/events";
import { getSavedVendors } from "@/lib/saved-vendors";
import { updateEvent } from "../../actions";

type Params = { params: Promise<{ eventId: string }> };

export const metadata: Metadata = { title: "Event details" };

export default async function EventSettingsPage({ params }: Params) {
  const event = await getEventOr404((await params).eventId);
  const [{ editable }, { vendors }] = await Promise.all([getEventAccess(event.id), getSavedVendors(event.id)]);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-serif text-3xl text-plum md:text-4xl">Event details</h1>
        {/* On the pink app background muted text (text-cloak) is only 4.33:1, so use plum here. */}
        <p className="text-sm text-plum">
          {editable ? "You can change any of these at any time." : "This event is read-only, so its details can’t be changed."}
        </p>
      </div>
      <Card className="bg-ivory p-6 sm:p-8">
        {/* A disabled fieldset turns every field and button off at once (Slice 13b). */}
        <fieldset disabled={!editable} className="contents">
          <EventForm
            mode="edit"
            action={updateEvent.bind(null, event.id)}
            cancelHref={`/app/events/${event.id}`}
            initialValues={eventToFormValues(event)}
          />
        </fieldset>
      </Card>
      <ConfirmedVendorsCard eventId={event.id} vendors={vendors} />
    </div>
  );
}
