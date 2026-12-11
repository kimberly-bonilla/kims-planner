import type { Metadata } from "next";
import Link from "next/link";
import { canCreateEvent, eventLimitFor } from "@kims-planner/core";
import { EventForm } from "@/components/events/event-form";
import { UpgradePrompt } from "@/components/premium/upgrade-prompt";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { requireUser } from "@/lib/auth";
import { getIsPremium } from "@/lib/billing/premium";
import { getMyEvents, pickCurrentEvent } from "@/lib/events";
import { createEvent } from "../actions";

export const metadata: Metadata = { title: "Create your event" };

export default async function NewEventPage() {
  const [user, events, premium] = await Promise.all([requireUser(), getMyEvents(), getIsPremium()]);
  const current = pickCurrentEvent(events, user.activeEventId);
  const canCreate = canCreateEvent(events.length, eventLimitFor(premium));

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <h1 className="font-serif text-3xl text-plum md:text-4xl">{events.length > 0 ? "Create another event" : "Create your event"}</h1>

      {canCreate ? (
        <Card className="bg-ivory p-6 sm:p-8">
          <EventForm
            mode="create"
            action={createEvent}
            cancelHref="/app"
            initialValues={{
              name: "",
              type: "wedding",
              customType: "",
              eventDate: "",
              city: "",
              venue: "",
              currency: user.defaultCurrency,
            }}
          />
        </Card>
      ) : (
        <UpgradePrompt
          title="Plan more than one event"
          description="The free plan includes 1 event. Premium gives you unlimited events, so you can plan the shower, the wedding and everything in between."
        >
          {current && (
            <Button asChild variant="outline">
              <Link href={`/app/events/${current.id}`}>Go to {current.name}</Link>
            </Button>
          )}
        </UpgradePrompt>
      )}
    </div>
  );
}
