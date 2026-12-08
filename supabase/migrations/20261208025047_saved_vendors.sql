-- Slice 8: favourite vendors and track their status (VND-3, VST-1, VST-2).
-- A saved vendor belongs to one event. Free users move the status by hand
-- (Saved → Contacted → Replied → Confirmed); Premium outreach (Slices 16-17)
-- will set Contacted and Replied automatically. Slice 9 adds what happens
-- on Confirmed (budget line, saved contact details).

create type public.vendor_status as enum ('saved', 'contacted', 'replied', 'confirmed');

create table public.saved_vendors (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  -- If an admin deletes a vendor, it leaves everyone's lists too.
  vendor_id uuid not null references public.vendors (id) on delete cascade,
  status public.vendor_status not null default 'saved',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A vendor can only be saved once per event.
  constraint saved_vendors_event_vendor_key unique (event_id, vendor_id)
);

comment on table public.saved_vendors is 'Vendors saved to an event, with their status. Owner-only via is_event_owner().';

-- The unique constraint's index covers lookups by event; this one covers
-- the vendor foreign key (deletes from the directory).
create index saved_vendors_vendor_id_idx on public.saved_vendors (vendor_id);

create trigger saved_vendors_set_updated_at
  before update on public.saved_vendors
  for each row execute function public.set_updated_at();

alter table public.saved_vendors enable row level security;

create policy "Event owners can read saved vendors"
  on public.saved_vendors for select
  to authenticated
  using (public.is_event_owner(event_id));

-- Only vendors the user can see in the directory can be saved: the
-- sub-select runs under the vendors RLS policies (published, or admin).
create policy "Event owners can save published vendors"
  on public.saved_vendors for insert
  to authenticated
  with check (
    public.is_event_owner(event_id)
    and exists (select 1 from public.vendors v where v.id = vendor_id)
  );

create policy "Event owners can update saved vendors"
  on public.saved_vendors for update
  to authenticated
  using (public.is_event_owner(event_id))
  with check (public.is_event_owner(event_id));

create policy "Event owners can remove saved vendors"
  on public.saved_vendors for delete
  to authenticated
  using (public.is_event_owner(event_id));

-- Column privileges: a new saved vendor always starts as Saved, only the
-- status can change afterwards (never the event or vendor), and ids and
-- timestamps are never set by the client.
revoke all on public.saved_vendors from anon, authenticated;
grant select, delete on public.saved_vendors to authenticated;
grant insert (event_id, vendor_id) on public.saved_vendors to authenticated;
grant update (status) on public.saved_vendors to authenticated;
