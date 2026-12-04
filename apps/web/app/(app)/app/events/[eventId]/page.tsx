import type { Metadata } from "next";
import Link from "next/link";
import { eventTypeLabel, formatEventDate, formatMoney, utcDateString } from "@kims-planner/core";
import { LaceBorder } from "@/components/brand/lace-border";
import { CountdownCard } from "@/components/dashboard/countdown-card";
import { SummaryCard } from "@/components/dashboard/summary-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getBudgetSummary } from "@/lib/budget";
import { getEventOr404 } from "@/lib/events";
import { getRsvpCounts } from "@/lib/guests";

type Params = { params: Promise<{ eventId: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const event = await getEventOr404((await params).eventId);
  return { title: event.name };
}

/** Event dashboard (DSH-1 to DSH-3). Slice 11 fills Coming up (DSH-4). */
export default async function EventDashboardPage({ params }: Params) {
  const event = await getEventOr404((await params).eventId);
  const [rsvp, budget] = await Promise.all([getRsvpCounts(event.id), getBudgetSummary(event.id)]);
  const guestsHref = `/app/events/${event.id}/guests`;
  const budgetHref = `/app/events/${event.id}/budget`;
  const place = [event.venue, event.city].filter(Boolean).join(", ");

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <Card className="overflow-hidden bg-ivory">
        <LaceBorder />
        <div className="flex flex-col items-center gap-6 px-6 py-10 text-center">
          <div className="flex flex-col items-center gap-2">
            <p className="text-xs font-light uppercase tracking-[0.3em] text-cloak">
              {eventTypeLabel(event.type, event.custom_type)}
            </p>
            <h1 className="font-serif text-4xl text-plum md:text-5xl">{event.name}</h1>
            <p className="text-base text-plum">{formatEventDate(event.event_date)}</p>
            {place && <p className="text-sm text-cloak">{place}</p>}
          </div>

          <CountdownCard eventDate={event.event_date} serverToday={utcDateString(new Date())} />

          <Button asChild variant="outline">
            <Link href={`/app/events/${event.id}/settings`}>Edit event details</Link>
          </Button>
        </div>
        <LaceBorder flip />
      </Card>

      {/* One column on phones, two on tablets, three on laptops (DES-5). */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3" data-testid="summary-grid">
        {rsvp.invited > 0 ? (
          <SummaryCard
            title="Guests & RSVPs"
            value={`${rsvp.invited} ${rsvp.invited === 1 ? "guest" : "guests"}`}
            detail={`${rsvp.attending} attending · ${rsvp.declined} declined · ${rsvp.pending} pending`}
            href={guestsHref}
            linkLabel="Manage guests"
          />
        ) : (
          <SummaryCard
            title="Guests & RSVPs"
            emptyText="Add your guests to see who's attending, declined or still pending."
            href={guestsHref}
            linkLabel="Add your first guest"
          />
        )}
        {budget.expenseCount > 0 ? (
          <SummaryCard
            title="Budget"
            value={formatMoney(budget.estimated, event.currency)}
            detail={`Estimated total · ${formatMoney(budget.actual, event.currency)} actual`}
            href={budgetHref}
            linkLabel="Open budget"
          />
        ) : (
          <SummaryCard
            title="Budget"
            emptyText="Track estimated and actual costs by category."
            href={budgetHref}
            linkLabel="Set up your budget"
          />
        )}
        <SummaryCard
          title="Coming up"
          emptyText="Your next tasks and appointments will appear here."
          comingSoon
          className="md:col-span-2 lg:col-span-1"
        />
      </div>
    </div>
  );
}
