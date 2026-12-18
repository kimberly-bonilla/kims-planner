-- Slice 17: capture vendor replies (HUB-1, HUB-2, INT-9).
--
-- Vendors reply to reply+{token}@{reply domain}. Resend receives the email
-- and calls our webhook, which (as the service role) records it here with
-- record_vendor_reply(): the reply joins that vendor's conversation, the
-- vendor becomes Replied, and the user gets a notification. Files the vendor
-- attached go to the private message-attachments bucket. Emails we can't
-- match are kept in inbound_failures instead of being dropped.

-- Messages: the full text (with quoted history) beside the trimmed reply, the
-- sender's name, and the email's Message-ID (used to thread replies, 18b).
alter table public.messages
  add column body_raw text check (body_raw is null or char_length(body_raw) <= 200000),
  add column from_name text check (from_name is null or char_length(from_name) <= 200),
  add column email_message_id text check (email_message_id is null or char_length(email_message_id) <= 1000);

-- Files attached to a message (vendor replies for now).
create table public.message_attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages (id) on delete cascade,
  storage_path text not null unique check (char_length(storage_path) <= 1000),
  filename text not null check (char_length(filename) between 1 and 255),
  content_type text not null check (char_length(content_type) <= 255),
  size_bytes integer not null check (size_bytes >= 0),
  created_at timestamptz not null default now()
);

create index message_attachments_message_id_idx on public.message_attachments (message_id);

alter table public.message_attachments enable row level security;

create policy "Owners can read their message attachments"
on public.message_attachments for select to authenticated
using (
  exists (
    select 1
    from public.messages m
    join public.inquiry_vendors iv on iv.id = m.inquiry_vendor_id
    where m.id = message_id and public.is_inquiry_owner(iv.inquiry_id)
  )
);

-- Reading only: the server records attachments.
revoke all on public.message_attachments from anon, authenticated;
grant select on public.message_attachments to authenticated;
grant select, insert, delete on public.message_attachments to service_role;

-- Emails the webhook received but couldn't place (no reply address, or a
-- token that matches no vendor). Kept so nothing is silently lost; only the
-- server and the database owner can see them.
create table public.inbound_failures (
  id uuid primary key default gen_random_uuid(),
  received_at timestamptz not null default now(),
  provider_email_id text check (provider_email_id is null or char_length(provider_email_id) <= 200),
  reason text not null check (char_length(reason) <= 200),
  payload jsonb not null default '{}'::jsonb
);

create index inbound_failures_received_at_idx on public.inbound_failures (received_at desc);

alter table public.inbound_failures enable row level security;
revoke all on public.inbound_failures from anon, authenticated;
grant select, insert on public.inbound_failures to service_role;

-- Private storage for vendors' files, at {owner id}/{message id}/{file}.
-- Owners can read their own; only the server writes.
insert into storage.buckets (id, name, public, file_size_limit)
values ('message-attachments', 'message-attachments', false, 10485760)
on conflict (id) do nothing;

create policy "Owners can read their message files"
  on storage.objects for select to authenticated
  using (bucket_id = 'message-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Record one vendor reply. Server only (the webhook). Returns one row when the
-- reply token matches a vendor: inserted is false if this email was already
-- recorded (webhooks can arrive twice), and then nothing else changes.
-- Returns no rows when the token matches nothing.
create or replace function public.record_vendor_reply(
  token text,
  provider_id text,
  sender_email text,
  sender_name text,
  recipient_email text,
  message_subject text,
  reply_text text,
  full_text text,
  message_html text,
  rfc_message_id text,
  received_at timestamptz
)
returns table (
  message_id uuid,
  inserted boolean,
  inquiry_vendor_id uuid,
  owner_id uuid,
  event_id uuid,
  event_name text,
  vendor_name text,
  notification_id uuid
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_iv public.inquiry_vendors;
  row_inquiry public.inquiries;
  row_event public.events;
  name_of_vendor text;
  new_message_id uuid;
  new_notification_id uuid;
begin
  select * into row_iv from public.inquiry_vendors where reply_token = token for update;
  if not found then
    return;
  end if;
  select * into row_inquiry from public.inquiries where id = row_iv.inquiry_id;
  select * into row_event from public.events where id = row_inquiry.event_id;
  select coalesce(row_iv.vendor_name, v.business_name, 'A vendor') into name_of_vendor
  from (select 1) one
  left join public.saved_vendors sv on sv.id = row_iv.saved_vendor_id
  left join public.vendors v on v.id = sv.vendor_id;

  insert into public.messages (
    inquiry_vendor_id, direction, from_email, from_name, to_email, subject,
    body_text, body_raw, body_html, provider_message_id, email_message_id, sent_or_received_at
  )
  values (
    row_iv.id, 'inbound',
    left(coalesce(nullif(btrim(sender_email), ''), 'unknown'), 400),
    left(nullif(btrim(sender_name), ''), 200),
    left(coalesce(recipient_email, ''), 400),
    left(coalesce(nullif(btrim(message_subject), ''), '(no subject)'), 300),
    left(coalesce(reply_text, ''), 100000),
    left(full_text, 200000),
    message_html,
    provider_id,
    left(rfc_message_id, 1000),
    coalesce(received_at, now())
  )
  on conflict (provider_message_id) do nothing
  returning id into new_message_id;

  if new_message_id is null then
    -- Already recorded: report it, change nothing.
    return query
      select m.id, false, row_iv.id, row_event.owner_id, row_event.id, row_event.name, name_of_vendor, null::uuid
      from public.messages m where m.provider_message_id = provider_id;
    return;
  end if;

  -- Contacted (or still Saved) becomes Replied; Replied and Confirmed stay.
  update public.saved_vendors
  set status = 'replied'
  where id = row_iv.saved_vendor_id and status in ('saved', 'contacted');

  new_notification_id := public.notify_user(
    row_event.owner_id,
    row_event.id,
    'vendor_reply',
    left(name_of_vendor || ' replied to your inquiry', 200),
    left(coalesce(nullif(btrim(message_subject), ''), row_event.name), 1000),
    '/app/events/' || row_event.id || '/hub'
  );

  return query
    select new_message_id, true, row_iv.id, row_event.owner_id, row_event.id, row_event.name, name_of_vendor, new_notification_id;
end;
$$;

revoke execute on function public.record_vendor_reply(text, text, text, text, text, text, text, text, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.record_vendor_reply(text, text, text, text, text, text, text, text, text, text, timestamptz)
  to service_role;
