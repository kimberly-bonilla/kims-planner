-- Slice 16: send inquiries to every selected vendor (OUT-6, NFR-5, TEC-4).
--
-- The server sends one email per vendor (Resend), from the app's domain,
-- with a Reply-To that carries the vendor's reply_token. Each sent email is
-- stored as an outbound message, and the vendor's status becomes Contacted.
--
-- Rules enforced here, not only in the app:
--   * Only the owner sends, with Premium, from an editable event, once
--     approved. Each vendor is claimed once, so a double click sends once.
--   * At most 25 vendor emails per user per day and 5 inquiries per hour.
--   * Results are recorded by the server only (service role).
--   * Conversations survive the vendor being removed from My vendors.

-- ---------------------------------------------------------------------------
-- Inquiry vendors: sending state, and a copy of who was contacted
-- ---------------------------------------------------------------------------
alter table public.inquiry_vendors drop constraint inquiry_vendors_send_status_check;
alter table public.inquiry_vendors
  add constraint inquiry_vendors_send_status_check check (send_status in ('pending', 'sending', 'sent', 'failed')),
  add column claimed_at timestamptz,
  add column vendor_name text check (char_length(vendor_name) <= 200),
  add column vendor_email text check (char_length(vendor_email) <= 320);

-- Removing a vendor from My vendors used to delete it from every inquiry.
-- Now it still leaves unsent ones (trigger below), but contacted vendors keep
-- their conversation, named from vendor_name / vendor_email.
alter table public.inquiry_vendors alter column saved_vendor_id drop not null;
alter table public.inquiry_vendors drop constraint inquiry_vendors_saved_vendor_id_fkey;
alter table public.inquiry_vendors
  add constraint inquiry_vendors_saved_vendor_id_fkey
  foreign key (saved_vendor_id) references public.saved_vendors (id) on delete set null;

create or replace function public.remove_unsent_inquiry_vendors()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.inquiry_vendors where saved_vendor_id = old.id and send_status = 'pending';
  return old;
end;
$$;

revoke execute on function public.remove_unsent_inquiry_vendors() from public, anon, authenticated;

create trigger saved_vendors_remove_unsent_inquiry_vendors
  before delete on public.saved_vendors
  for each row execute function public.remove_unsent_inquiry_vendors();

-- ---------------------------------------------------------------------------
-- Messages
-- ---------------------------------------------------------------------------
create type public.message_direction as enum ('outbound', 'inbound');

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  inquiry_vendor_id uuid not null references public.inquiry_vendors (id) on delete cascade,
  direction public.message_direction not null,
  from_email text not null check (char_length(from_email) <= 400),
  to_email text not null check (char_length(to_email) <= 400),
  subject text not null check (char_length(subject) <= 300),
  body_text text not null check (char_length(body_text) <= 100000),
  body_html text,
  provider_message_id text unique,
  sent_or_received_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index messages_inquiry_vendor_id_idx on public.messages (inquiry_vendor_id, sent_or_received_at);

alter table public.messages enable row level security;

create policy "Owners can read their messages"
on public.messages for select to authenticated
using (
  exists (
    select 1 from public.inquiry_vendors iv
    where iv.id = inquiry_vendor_id and public.is_inquiry_owner(iv.inquiry_id)
  )
);

-- Reading only: the server records messages.
grant select on public.messages to authenticated;

-- ---------------------------------------------------------------------------
-- Sending limits
-- ---------------------------------------------------------------------------
create table public.send_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('vendor_emails_day', 'inquiries_hour')),
  period_start timestamptz not null,
  count integer not null default 0 check (count >= 0),
  primary key (user_id, kind, period_start)
);

alter table public.send_usage enable row level security;

create policy "Users can read their own sending usage"
on public.send_usage for select to authenticated
using (user_id = (select auth.uid()));

grant select on public.send_usage to authenticated;

-- 25 vendor emails per day (UTC) and 5 inquiries per hour. Mirrored by
-- SEND_LIMITS in packages/core/src/inquiry-send.ts.
create or replace function public.send_limit(usage_kind text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case usage_kind when 'vendor_emails_day' then 25 when 'inquiries_hour' then 5 end;
$$;

-- Count a send against both limits, or raise without counting anything.
-- Internal: called by the start functions below.
create or replace function public.take_send_quota(uid uuid, vendor_emails integer, inquiries integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  used integer;
begin
  if vendor_emails > 0 then
    insert into public.send_usage as u (user_id, kind, period_start, count)
    values (uid, 'vendor_emails_day', date_trunc('day', now(), 'UTC'), vendor_emails)
    on conflict (user_id, kind, period_start) do update
      set count = u.count + excluded.count
      where u.count + excluded.count <= public.send_limit('vendor_emails_day')
    returning u.count into used;
    if used is null or used > public.send_limit('vendor_emails_day') then
      raise exception 'send_limit_day';
    end if;
  end if;
  if inquiries > 0 then
    used := null;
    insert into public.send_usage as u (user_id, kind, period_start, count)
    values (uid, 'inquiries_hour', date_trunc('hour', now()), inquiries)
    on conflict (user_id, kind, period_start) do update
      set count = u.count + excluded.count
      where u.count + excluded.count <= public.send_limit('inquiries_hour')
    returning u.count into used;
    if used is null or used > public.send_limit('inquiries_hour') then
      raise exception 'send_limit_hour';
    end if;
  end if;
end;
$$;

revoke execute on function public.take_send_quota(uuid, integer, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Sending
-- ---------------------------------------------------------------------------
-- Start sending an approved inquiry: claims every unsent vendor (so a second
-- click finds nothing to send) and returns who to email. The server then
-- sends and records each result with record_vendor_send.
-- Errors:
--   inquiry_not_allowed (42501)   not the owner, no Premium, or read-only event
--   inquiry_not_approved (22023)  still a draft, or already sending/sent
--   inquiry_vendor_count (22023)  no vendor left to send to
--   send_limit_day / send_limit_hour (P0001)
create or replace function public.start_inquiry_send(target_inquiry_id uuid)
returns table (inquiry_vendor_id uuid, vendor_name text, vendor_email text, reply_token text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.inquiries;
  sendable integer;
begin
  select * into target from public.inquiries where id = target_inquiry_id for update;
  if target.id is null or not public.is_event_owner(target.event_id) or not public.can_write_inquiries(target.event_id) then
    raise exception 'inquiry_not_allowed' using errcode = '42501';
  end if;
  if target.status <> 'approved' then
    raise exception 'inquiry_not_approved' using errcode = '22023';
  end if;

  -- Vendors no longer listed or without an email can't be sent to.
  update public.inquiry_vendors iv
  set send_status = 'failed', error = 'This vendor no longer has an email address in the directory.'
  from public.saved_vendors s
  join public.vendors v on v.id = s.vendor_id
  where iv.inquiry_id = target_inquiry_id
    and iv.send_status = 'pending'
    and iv.saved_vendor_id = s.id
    and (v.contact_email is null or not v.is_published);

  select count(*) into sendable
  from public.inquiry_vendors
  where inquiry_id = target_inquiry_id and send_status = 'pending';
  if sendable = 0 then
    raise exception 'inquiry_vendor_count' using errcode = '22023';
  end if;

  perform public.take_send_quota((select auth.uid()), sendable, 1);

  update public.inquiries set status = 'sending' where id = target_inquiry_id;

  return query
  update public.inquiry_vendors iv
  set send_status = 'sending',
      claimed_at = now(),
      error = null,
      vendor_name = v.business_name,
      vendor_email = v.contact_email
  from public.saved_vendors s
  join public.vendors v on v.id = s.vendor_id
  where iv.inquiry_id = target_inquiry_id
    and iv.send_status = 'pending'
    and iv.saved_vendor_id = s.id
  returning iv.id, iv.vendor_name, iv.vendor_email, iv.reply_token;
end;
$$;

revoke execute on function public.start_inquiry_send(uuid) from public, anon;
grant execute on function public.start_inquiry_send(uuid) to authenticated;

-- Retry one vendor whose send failed (or got stuck for 10 minutes).
-- Errors: inquiry_not_allowed (42501), send_not_retryable (22023), send_limit_day.
create or replace function public.start_vendor_retry(target_inquiry_vendor_id uuid)
returns table (inquiry_vendor_id uuid, vendor_name text, vendor_email text, reply_token text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_iv public.inquiry_vendors;
  target public.inquiries;
  current_email text;
  current_name text;
begin
  select * into row_iv from public.inquiry_vendors where id = target_inquiry_vendor_id for update;
  select * into target from public.inquiries where id = row_iv.inquiry_id;
  if row_iv.id is null or not public.is_event_owner(target.event_id) or not public.can_write_inquiries(target.event_id) then
    raise exception 'inquiry_not_allowed' using errcode = '42501';
  end if;
  if target.status not in ('approved', 'sending', 'sent')
     or not (row_iv.send_status = 'failed' or (row_iv.send_status = 'sending' and row_iv.claimed_at < now() - interval '10 minutes')) then
    raise exception 'send_not_retryable' using errcode = '22023';
  end if;

  select v.business_name, v.contact_email into current_name, current_email
  from public.saved_vendors s join public.vendors v on v.id = s.vendor_id
  where s.id = row_iv.saved_vendor_id and v.is_published;
  current_email := coalesce(current_email, row_iv.vendor_email);
  if current_email is null then
    raise exception 'send_not_retryable' using errcode = '22023';
  end if;

  perform public.take_send_quota((select auth.uid()), 1, 0);

  return query
  update public.inquiry_vendors iv
  set send_status = 'sending',
      claimed_at = now(),
      error = null,
      vendor_name = coalesce(current_name, iv.vendor_name),
      vendor_email = current_email
  where iv.id = target_inquiry_vendor_id
  returning iv.id, iv.vendor_name, iv.vendor_email, iv.reply_token;
end;
$$;

revoke execute on function public.start_vendor_retry(uuid) from public, anon;
grant execute on function public.start_vendor_retry(uuid) to authenticated;

-- Record one vendor's result (server only). On success: store the outbound
-- message and mark the saved vendor Contacted (never lowering Replied or
-- Confirmed). When no vendor is left sending, the inquiry becomes Sent (if
-- any email went) or back to Approved (if all failed, to retry).
create or replace function public.record_vendor_send(
  target_inquiry_vendor_id uuid,
  succeeded boolean,
  provider_id text,
  failure text,
  from_address text,
  to_address text,
  message_subject text,
  message_body text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_iv public.inquiry_vendors;
begin
  update public.inquiry_vendors
  set send_status = case when succeeded then 'sent' else 'failed' end,
      sent_at = case when succeeded then now() else sent_at end,
      error = case when succeeded then null else left(coalesce(failure, 'Sending failed.'), 500) end,
      claimed_at = null
  where id = target_inquiry_vendor_id and send_status = 'sending'
  returning * into row_iv;
  if row_iv.id is null then
    return;
  end if;

  -- The refund for a failure happens in the same call, so it can't be skipped.
  if not succeeded then
    update public.send_usage u
    set count = u.count - 1
    from public.inquiries i
    join public.events e on e.id = i.event_id
    where i.id = row_iv.inquiry_id
      and u.user_id = e.owner_id
      and u.kind = 'vendor_emails_day'
      and u.period_start = date_trunc('day', now(), 'UTC')
      and u.count > 0;
  else
    insert into public.messages (inquiry_vendor_id, direction, from_email, to_email, subject, body_text, provider_message_id)
    values (row_iv.id, 'outbound', from_address, to_address, message_subject, message_body, provider_id);

    update public.saved_vendors set status = 'contacted' where id = row_iv.saved_vendor_id and status = 'saved';
  end if;

  update public.inquiries i
  set status = case when exists (select 1 from public.inquiry_vendors x where x.inquiry_id = i.id and x.send_status = 'sent') then 'sent' else 'approved' end::public.inquiry_status,
      sent_at = case when exists (select 1 from public.inquiry_vendors x where x.inquiry_id = i.id and x.send_status = 'sent') then coalesce(i.sent_at, now()) else i.sent_at end
  where i.id = row_iv.inquiry_id
    and not exists (select 1 from public.inquiry_vendors x where x.inquiry_id = i.id and x.send_status in ('pending', 'sending'));
end;
$$;

revoke execute on function public.record_vendor_send(uuid, boolean, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_vendor_send(uuid, boolean, text, text, text, text, text, text) to service_role;
