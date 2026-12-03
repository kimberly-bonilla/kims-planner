import type { Metadata } from "next";
import { GuestManager } from "@/components/guests/guest-manager";
import { getEventOr404 } from "@/lib/events";
import { getGuests } from "@/lib/guests";

type Params = { params: Promise<{ eventId: string }> };

export const metadata: Metadata = { title: "Guests & RSVPs" };

export default async function GuestsPage({ params }: Params) {
  const event = await getEventOr404((await params).eventId);
  const guests = await getGuests(event.id);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-serif text-3xl text-plum md:text-4xl">Guest list &amp; RSVPs</h1>
        {/* Plum, not cloak: this sits on the pink app background (contrast rule in globals.css). */}
        <p className="text-sm text-plum">Who&rsquo;s coming to {event.name}.</p>
      </div>
      <GuestManager eventId={event.id} guests={guests} />
    </div>
  );
}
