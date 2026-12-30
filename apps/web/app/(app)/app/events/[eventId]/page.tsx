import type { Metadata } from "next";
import Link from "next/link";
import {
  countTasks,
  countVendorStatuses,
  eventTypeLabel,
  formatEventDate,
  formatMoney,
  utcDateString,
  vendorStatusSummary,
} from "@kims-planner/core";
import { LaceBorder } from "@/components/brand/lace-border";
import { CountdownCard } from "@/components/dashboard/countdown-card";
import { SummaryCard } from "@/components/dashboard/summary-card";
import { UpcomingList } from "@/components/dashboard/upcoming-list";
import { ConfirmedVendorsCard } from "@/components/vendors/confirmed-vendors-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getBudgetSummary } from "@/lib/budget";
import { getUpcomingAppointments } from "@/lib/calendar";
import { getEventAccess } from "@/lib/event-access";
import { getEventOr404 } from "@/lib/events";
import { getRsvpCounts } from "@/lib/guests";
import { getSavedVendors } from "@/lib/saved-vendors";
import { getTasks } from "@/lib/tasks";

type Params = { params: Promise<{ eventId: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const event = await getEventOr404((await params).eventId);
  return { title: event.name };
}

/** Event dashboard (DSH-1 to DSH-4, plus saved vendors and checklist progress). */
export default async function EventDashboardPage({ params }: Params) {
  const event = await getEventOr404((await params).eventId);
  const serverToday = utcDateString(new Date());
  const [rsvp, budget, { vendors: savedVendors }, taskList, appointments, access] = await Promise.all([
    getRsvpCounts(event.id),
    getBudgetSummary(event.id),
    getSavedVendors(event.id),
    getTasks(event.id),
    getUpcomingAppointments(event.id, serverToday),
    getEventAccess(event.id),
  ]);
  const tasks = countTasks(taskList);
  const vendors = countVendorStatuses(savedVendors);
  const vendorsHref = `/app/events/${event.id}/vendors`;
  const guestsHref = `/app/events/${event.id}/guests`;
  const budgetHref = `/app/events/${event.id}/budget`;
  const checklistHref = `/app/events/${event.id}/checklist`;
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

          <CountdownCard eventDate={event.event_date} serverToday={serverToday} />

          <Button asChild variant="outline">
            <Link href={`/app/events/${event.id}/settings`}>{access.editable ? "Edit event details" : "View event details"}</Link>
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
        {vendors.total > 0 ? (
          <SummaryCard
            title="Vendors"
            value={`${vendors.total} ${vendors.total === 1 ? "vendor" : "vendors"}`}
            detail={vendorStatusSummary(vendors)}
            href={vendorsHref}
            linkLabel="Open My vendors"
          />
        ) : (
          <SummaryCard
            title="Vendors"
            emptyText="Save vendors from the directory and track who you've contacted."
            href="/app/vendors"
            linkLabel="Find vendors"
          />
        )}
        {tasks.total > 0 ? (
          <SummaryCard
            title="Checklist"
            value={`${tasks.done} of ${tasks.total}`}
            detail={`Tasks done · ${tasks.todo} to go`}
            href={checklistHref}
            linkLabel="Open checklist"
          />
        ) : (
          <SummaryCard
            title="Checklist"
            emptyText="Add the tasks you need to get done before the big day."
            href={checklistHref}
            linkLabel="Open checklist"
          />
        )}
        {/* Two columns wide: its own row on tablets, beside Checklist on laptops, so the grid stays even. */}
        <UpcomingList eventId={event.id} serverToday={serverToday} tasks={taskList} appointments={appointments} />
      </div>

      <ConfirmedVendorsCard eventId={event.id} vendors={savedVendors} />
    </div>
  );
}
