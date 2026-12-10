-- Slice 11: calendar appointments (CAL-1 to CAL-3).
--
-- Appointments are stored as the user typed them: a calendar date and an
-- optional wall-clock time ("June 3, 2:30 PM"; no time = all day), like task
-- due dates. That way every viewer and the server agree on which day an
-- appointment is on. time_zone records where the user was when they saved it,
-- so reminders (Slice 21b) can work out the exact moment to send.

create type public.appointment_kind as enum (
  'appointment',
  'vendor_consultation',
  'dress_fitting',
  'hair_appointment',
  'deadline'
);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  kind public.appointment_kind not null default 'appointment',
  starts_on date not null check (starts_on between date '2000-01-01' and date '2100-12-31'),
  -- null = all day.
  start_time time check (start_time is null or extract(second from start_time) = 0),
  -- An IANA name such as 'America/Toronto' (checked in the app with Intl).
  time_zone text not null check (char_length(time_zone) between 1 and 64 and time_zone ~ '^[A-Za-z0-9_+\-/]+$'),
  notes text check (notes is null or char_length(notes) <= 1000),
  -- Optional link to one of this event's saved vendors (Slice 8).
  saved_vendor_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Only a vendor saved to the *same* event; removing it from My vendors
  -- keeps the appointment and clears just the link (Postgres 15+ syntax).
  constraint appointments_saved_vendor_fkey foreign key (saved_vendor_id, event_id)
    references public.saved_vendors (id, event_id) on delete set null (saved_vendor_id)
);

comment on table public.appointments is 'Calendar appointments for an event. Owner-only via is_event_owner().';

create index appointments_event_id_starts_on_idx on public.appointments (event_id, starts_on, start_time);
create index appointments_saved_vendor_id_idx on public.appointments (saved_vendor_id) where saved_vendor_id is not null;

create trigger appointments_set_updated_at
  before update on public.appointments
  for each row execute function public.set_updated_at();

alter table public.appointments enable row level security;

create policy "Event owners can read appointments"
  on public.appointments for select
  to authenticated
  using (public.is_event_owner(event_id));

create policy "Event owners can add appointments"
  on public.appointments for insert
  to authenticated
  with check (public.is_event_owner(event_id));

create policy "Event owners can update appointments"
  on public.appointments for update
  to authenticated
  using (public.is_event_owner(event_id))
  with check (public.is_event_owner(event_id));

create policy "Event owners can delete appointments"
  on public.appointments for delete
  to authenticated
  using (public.is_event_owner(event_id));

-- Column privileges: an appointment can't move to another event, and ids and
-- timestamps are never set by the client.
revoke all on public.appointments from anon, authenticated;
grant select, delete on public.appointments to authenticated;
grant insert (event_id, title, kind, starts_on, start_time, time_zone, notes, saved_vendor_id)
  on public.appointments to authenticated;
grant update (title, kind, starts_on, start_time, time_zone, notes, saved_vendor_id)
  on public.appointments to authenticated;
