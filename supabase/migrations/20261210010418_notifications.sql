-- Slice 12: in-app notifications (NTF-1), first trigger: RSVP changes.
--
-- Notifications are written only by the server: by database triggers (like the
-- RSVP one below) or by notify_user() with the service role (vendor replies,
-- reminders and other triggers in later slices). Users can read their own and
-- mark them read; nothing else.

create type public.notification_type as enum (
  'vendor_reply',
  'appointment_upcoming',
  'rsvp_update',
  'budget_reminder',
  'task_due',
  'event_reminder'
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Deleting the event deletes its notifications too.
  event_id uuid references public.events (id) on delete cascade,
  type public.notification_type not null,
  title text not null check (char_length(title) between 1 and 200),
  body text check (body is null or char_length(body) <= 1000),
  -- Where clicking it goes: always a path inside the app, never another site.
  link text check (link is null or (link ~ '^/app(/|$)' and link !~ '[[:space:]\\]')),
  read_at timestamptz,
  -- Channels it has gone out on besides in-app (email, push; Slices 21b and 25).
  channels_sent text[] not null default '{}',
  created_at timestamptz not null default now()
);

comment on table public.notifications is 'In-app notifications. Users read and mark read their own; only the server inserts.';

create index notifications_user_id_created_at_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;
create index notifications_event_id_idx on public.notifications (event_id) where event_id is not null;

alter table public.notifications enable row level security;

create policy "Users can read their notifications"
  on public.notifications for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "Users can mark their notifications read"
  on public.notifications for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Clients may only read, and change read_at. No insert or delete.
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- The single way to create a notification. Server-side only (service role and
-- the triggers below); never callable from the browser.
create or replace function public.notify_user(
  target_user_id uuid,
  target_event_id uuid,
  kind public.notification_type,
  notification_title text,
  notification_body text,
  notification_link text
)
returns uuid
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, event_id, type, title, body, link)
  values (target_user_id, target_event_id, kind, notification_title, notification_body, notification_link)
  returning id;
$$;

revoke execute on function public.notify_user(uuid, uuid, public.notification_type, text, text, text)
  from public, anon, authenticated;
grant execute on function public.notify_user(uuid, uuid, public.notification_type, text, text, text)
  to service_role;

-- RSVP update: one notification to the event's owner each time a guest's
-- RSVP actually changes, however it was changed (guest list, edit form, or
-- the mobile app writing to the table directly later).
create or replace function public.notify_rsvp_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner uuid;
  event_name text;
  headline text;
begin
  select e.owner_id, e.name into owner, event_name
  from public.events e
  where e.id = new.event_id;

  if owner is null then
    return new;
  end if;

  headline := case new.rsvp_status
    when 'attending' then new.name || ' is attending'
    when 'declined' then new.name || ' declined'
    else new.name || '''s RSVP is pending'
  end;

  perform public.notify_user(
    owner,
    new.event_id,
    'rsvp_update',
    left(headline, 200),
    left(event_name, 1000),
    '/app/events/' || new.event_id || '/guests'
  );
  return new;
end;
$$;

revoke execute on function public.notify_rsvp_change() from public, anon, authenticated;

create trigger guests_notify_rsvp_change
  after update of rsvp_status on public.guests
  for each row
  when (old.rsvp_status is distinct from new.rsvp_status)
  execute function public.notify_rsvp_change();
