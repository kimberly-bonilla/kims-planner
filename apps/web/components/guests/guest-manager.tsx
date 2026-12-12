"use client";

import { useCallback, useMemo, useOptimistic, useState, useTransition } from "react";
import { countRsvps, filterGuests, guestToFormValues, rsvpLabel, type RsvpStatus } from "@kims-planner/core";
import { addGuest, deleteGuest, setRsvpStatus, updateGuest } from "@/app/(app)/app/events/[eventId]/guests/actions";
import { FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { Guest } from "@/lib/guests";
import { GuestForm } from "./guest-form";
import { useEventReadOnly } from "@/components/events/event-read-only";
import { RsvpPill } from "./rsvp-pill";
import { RsvpTotals } from "./rsvp-totals";

type DialogState = { mode: "add" } | { mode: "edit"; guest: Guest } | { mode: "delete"; guest: Guest } | null;

const EMPTY_FORM = { name: "", email: "", phone: "", rsvpStatus: "pending", notes: "" };

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex size-11 items-center justify-center rounded-md text-plum hover:bg-chablis"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6">
        {children}
      </svg>
    </button>
  );
}

/** Guest list with RSVP totals, search, inline RSVP changes and add/edit/delete (GST-1 to GST-4). */
export function GuestManager({ eventId, guests }: { eventId: string; guests: Guest[] }) {
  const readOnly = useEventReadOnly();
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<DialogState>(null);
  // Announced to screen readers (polite) and shown briefly: "Amara was added."
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // RSVP changes show instantly; the server action confirms them in the background.
  const [optimisticGuests, applyRsvp] = useOptimistic(guests, (state, change: { id: string; status: RsvpStatus }) =>
    state.map((g) => (g.id === change.id ? { ...g, rsvp_status: change.status } : g)),
  );

  const counts = useMemo(() => countRsvps(optimisticGuests), [optimisticGuests]);
  const visible = useMemo(() => filterGuests(optimisticGuests, query), [optimisticGuests, query]);

  const changeRsvp = (guest: Guest, status: RsvpStatus) => {
    setError(null);
    startTransition(async () => {
      applyRsvp({ id: guest.id, status });
      const result = await setRsvpStatus(eventId, guest.id, status);
      if (result.ok) setAnnouncement(`${guest.name} is now ${rsvpLabel(status).toLowerCase()}.`);
      else setError(result.message); // the optimistic value rolls back automatically
    });
  };

  const closeDialog = useCallback(() => setDialog(null), []);
  const onSaved = useCallback((message: string) => {
    setAnnouncement(message);
    setDialog(null);
  }, []);

  return (
    <div className="flex flex-col gap-5">
      <RsvpTotals counts={counts} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="w-full sm:max-w-xs">
          <label htmlFor="guest-search" className="sr-only">
            Search guests
          </label>
          <Input
            id="guest-search"
            type="search"
            placeholder="Search by name or email"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {!readOnly && <Button onClick={() => setDialog({ mode: "add" })}>Add guest</Button>}
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {error && <FormMessage tone="error">{error}</FormMessage>}

      {guests.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-rosy/40 bg-white px-6 py-12 text-center">
          <p className="font-script text-4xl text-plum">Who&rsquo;s coming?</p>
          <p className="max-w-sm text-sm text-cloak">
            {readOnly ? "This event has no guests." : "Add your first guest to start tracking RSVPs."}
          </p>
        </div>
      ) : visible.length === 0 ? (
        <p className="rounded-lg border border-rosy/40 bg-white px-6 py-8 text-center text-sm text-cloak">
          No guests match &ldquo;{query.trim()}&rdquo;.
        </p>
      ) : (
        // overflow-x-auto: if a row is ever wider than the screen, the table scrolls inside its card.
        // relative: screen-reader-only text (position: absolute) in the table otherwise escapes
        // the scroll container and makes the whole page scroll sideways on phones.
        <div className="relative overflow-x-auto rounded-lg border border-rosy/40 bg-white">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Guest list</caption>
            <thead className="border-b border-rosy/40 bg-ivory text-xs uppercase tracking-[0.15em] text-cloak">
              <tr>
                <th scope="col" className="px-3 py-3 font-medium sm:px-4">
                  Guest
                </th>
                <th scope="col" className="px-2 py-3 font-medium">
                  RSVP
                </th>
                <th scope="col" className="hidden px-4 py-3 font-medium md:table-cell">
                  Email
                </th>
                <th scope="col" className="hidden px-4 py-3 font-medium lg:table-cell">
                  Phone
                </th>
                <th scope="col" className="hidden px-4 py-3 font-medium xl:table-cell">
                  Notes
                </th>
                <th scope="col" className="px-2 py-3 text-right font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rosy/30">
              {visible.map((g) => (
                <tr key={g.id}>
                  <th scope="row" className="px-3 py-2 align-middle font-normal sm:px-4">
                    <span className="block font-medium text-plum">{g.name}</span>
                    {/* On small screens the contact columns are hidden, so show them under the name. */}
                    {(g.email || g.phone) && (
                      <span className="block max-w-[8.5rem] truncate text-xs text-cloak sm:max-w-xs md:hidden">
                        {[g.email, g.phone].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </th>
                  <td className="px-2 py-2 align-middle">
                    <RsvpPill
                      guestName={g.name}
                      status={g.rsvp_status}
                      onChange={(s) => changeRsvp(g, s)}
                      readOnly={readOnly}
                    />
                  </td>
                  <td className="hidden max-w-56 truncate px-4 py-2 align-middle text-plum md:table-cell">{g.email}</td>
                  <td className="hidden whitespace-nowrap px-4 py-2 align-middle text-plum lg:table-cell">{g.phone}</td>
                  <td className="hidden max-w-64 truncate px-4 py-2 align-middle text-plum xl:table-cell">{g.notes}</td>
                  <td className="px-2 py-2 align-middle">
                    {/* One action per row keeps the table phone-width; Delete lives in the edit dialog. */}
                    <div className="flex justify-end">
                      {!readOnly && (
                        <IconButton label={`Edit ${g.name}`} onClick={() => setDialog({ mode: "edit", guest: g })}>
                          <path d="M4 20h4L19 9l-4-4L4 16v4Z" strokeLinejoin="round" />
                        </IconButton>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={dialog?.mode === "add"} onClose={closeDialog} title="Add a guest">
        {dialog?.mode === "add" && (
          <GuestForm
            mode="add"
            action={addGuest.bind(null, eventId)}
            initialValues={EMPTY_FORM}
            onCancel={closeDialog}
            onSaved={onSaved}
          />
        )}
      </Dialog>

      <Dialog open={dialog?.mode === "edit"} onClose={closeDialog} title="Edit guest">
        {dialog?.mode === "edit" && (
          <GuestForm
            key={dialog.guest.id}
            mode="edit"
            action={updateGuest.bind(null, eventId, dialog.guest.id)}
            initialValues={guestToFormValues(dialog.guest)}
            onCancel={closeDialog}
            onSaved={onSaved}
            onDelete={() => setDialog({ mode: "delete", guest: dialog.guest })}
          />
        )}
      </Dialog>

      <ConfirmDeleteDialog
        open={dialog?.mode === "delete"}
        title={dialog?.mode === "delete" ? `Delete ${dialog.guest.name}?` : "Delete guest?"}
        description="This removes the guest and their RSVP. It can't be undone."
        confirmLabel="Delete guest"
        onClose={closeDialog}
        onConfirm={async () => {
          if (dialog?.mode !== "delete") return { ok: true };
          const name = dialog.guest.name;
          const result = await deleteGuest(eventId, dialog.guest.id);
          if (result.ok) setAnnouncement(`${name} was deleted.`);
          return result;
        }}
      />
    </div>
  );
}
