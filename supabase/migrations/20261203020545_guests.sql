-- Slice 4: guest list and RSVP tracking (GST-1 to GST-4).

-- ---------------------------------------------------------------------------
-- Reusable ownership check for every table that belongs to an event
-- (guests now; budget, tasks, appointments … later).
-- security definer + empty search_path: it reads events without depending
-- on the caller's RLS context, and can't be hijacked through search_path.
-- ---------------------------------------------------------------------------
create or replace function public.is_event_owner(target_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.events e
    where e.id = target_event_id
      and e.owner_id = (select auth.uid())
  );
$$;

revoke execute on function public.is_event_owner(uuid) from public, anon;
grant execute on function public.is_event_owner(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Guests
-- ---------------------------------------------------------------------------
create type public.rsvp_status as enum ('attending', 'declined', 'pending');

create table public.guests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  -- GST-2: these five fields only.
  name text not null check (char_length(name) between 1 and 100),
  email text check (email is null or (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  phone text check (phone is null or char_length(phone) between 1 and 40),
  rsvp_status public.rsvp_status not null default 'pending', -- GST-3: new guests are Pending
  notes text check (notes is null or char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.guests is 'Guest list for an event. Owner-only via is_event_owner().';

create index guests_event_id_name_idx on public.guests (event_id, name);

create trigger guests_set_updated_at
  before update on public.guests
  for each row execute function public.set_updated_at();

alter table public.guests enable row level security;

create policy "Event owners can read guests"
  on public.guests for select
  to authenticated
  using (public.is_event_owner(event_id));

create policy "Event owners can add guests"
  on public.guests for insert
  to authenticated
  with check (public.is_event_owner(event_id));

create policy "Event owners can update guests"
  on public.guests for update
  to authenticated
  using (public.is_event_owner(event_id))
  with check (public.is_event_owner(event_id));

create policy "Event owners can delete guests"
  on public.guests for delete
  to authenticated
  using (public.is_event_owner(event_id));

-- Column privileges: a guest can't be moved to another event, and ids and
-- timestamps are never set by the client.
revoke all on public.guests from anon, authenticated;
grant select, delete on public.guests to authenticated;
grant insert (event_id, name, email, phone, rsvp_status, notes) on public.guests to authenticated;
grant update (name, email, phone, rsvp_status, notes) on public.guests to authenticated;
