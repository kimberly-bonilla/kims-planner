import Link from "next/link";
import { KEPT_EVENT_CHANGE_DAYS } from "@kims-planner/core";
import { chooseKeptEvent } from "@/app/(app)/app/events/actions";
import { CurrentPathInput } from "@/components/forms/current-path-input";
import { Button } from "@/components/ui/button";

const longDate = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/**
 * Shown on every page of a read-only event (Slice 13b): what happened, which
 * event can still be edited, and the two ways out (Premium, or editing this
 * event instead). Switching asks first, with a native disclosure, so it works
 * without JavaScript, and returns to the same page.
 */
export function ReadOnlyBanner({
  eventId,
  eventName,
  keptEvent,
  changeAvailableOn,
}: {
  eventId: string;
  eventName: string;
  keptEvent: { id: string; name: string } | null;
  /** When a different event can be chosen, or null if it can be now. */
  changeAvailableOn: Date | null;
}) {
  return (
    <section
      aria-labelledby="read-only-heading"
      data-testid="read-only-banner"
      className="mx-auto mb-6 flex max-w-6xl flex-col gap-3 rounded-lg border border-l-4 border-rosy/60 border-l-plum bg-ivory px-4 py-4 sm:px-5"
    >
      <h2 id="read-only-heading" className="font-serif text-xl font-medium text-plum">
        This event is read-only
      </h2>
      <p className="text-sm text-plum">
        Without Premium you can edit one event
        {keptEvent ? (
          <>
            :{" "}
            <Link href={`/app/events/${keptEvent.id}`} className="font-medium underline underline-offset-4">
              {keptEvent.name}
            </Link>
          </>
        ) : null}
        . Everything in {eventName} is still saved, and you can view it any time.
      </p>
      <div className="flex flex-wrap items-start gap-3">
        <Button asChild>
          <Link href="/pricing">Get Premium to edit every event</Link>
        </Button>
        {changeAvailableOn ? (
          <p className="self-center text-sm text-plum">
            You can choose a different event to edit on {longDate.format(changeAvailableOn)}.
          </p>
        ) : (
          <details className="group">
            <summary className="flex h-11 cursor-pointer list-none items-center rounded-md border border-plum px-4 text-sm font-medium text-plum hover:bg-chablis [&::-webkit-details-marker]:hidden">
              Edit this event instead
            </summary>
            <form action={chooseKeptEvent} className="mt-3 flex max-w-md flex-col gap-3 rounded-md border border-rosy/60 bg-white p-4">
              <p className="text-sm text-plum">
                You&rsquo;ll be able to edit {eventName}
                {keptEvent ? `, and ${keptEvent.name} becomes read-only` : ""}. You can change this once every{" "}
                {KEPT_EVENT_CHANGE_DAYS} days.
              </p>
              <input type="hidden" name="eventId" value={eventId} />
              {/* Stay on the page they were on (Guests, Budget…) after switching. */}
              <CurrentPathInput name="returnTo" fallback={`/app/events/${eventId}`} />
              <Button type="submit" className="self-start">
                Edit {eventName}
              </Button>
            </form>
          </details>
        )}
      </div>
    </section>
  );
}
