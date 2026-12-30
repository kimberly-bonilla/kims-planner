-- Slice 18: the vendor communication hub (HUB-3).
--
-- Adds read/unread per conversation, a summary view for the conversation
-- list, and notifications that open the vendor's own conversation.

-- When the user last read this conversation: replies saved after it are unread.
alter table public.inquiry_vendors add column last_read_at timestamptz;

-- One row per conversation (a contacted vendor in one inquiry), for the list.
-- security_invoker: the reader's own Row Level Security applies to every table
-- underneath, so people only ever see their own conversations.
--
-- Unread compares created_at (when we saved the reply), not when the email
-- says it was sent: a reply delivered late must still show as unread.
create view public.conversation_summaries
with (security_invoker = true)
as
select
  iv.id,
  iv.inquiry_id,
  i.event_id,
  i.category,
  iv.saved_vendor_id,
  -- The name when it was sent, so removed or unlisted vendors keep theirs.
  coalesce(iv.vendor_name, v.business_name, 'Vendor') as vendor_name,
  -- Null once the vendor is removed from My vendors.
  sv.status,
  last_message.direction as last_direction,
  last_message.subject as last_subject,
  left(last_message.body_text, 200) as last_preview,
  last_message.sent_or_received_at as last_at,
  (
    select count(*)::int
    from public.messages m
    where m.inquiry_vendor_id = iv.id
      and m.direction = 'inbound'
      and (iv.last_read_at is null or m.created_at > iv.last_read_at)
  ) as unread_count
from public.inquiry_vendors iv
join public.inquiries i on i.id = iv.inquiry_id
join lateral (
  select m.direction, m.subject, m.body_text, m.sent_or_received_at
  from public.messages m
  where m.inquiry_vendor_id = iv.id
  order by m.sent_or_received_at desc, m.created_at desc
  limit 1
) last_message on true
left join public.saved_vendors sv on sv.id = iv.saved_vendor_id
left join public.vendors v on v.id = sv.vendor_id;

comment on view public.conversation_summaries is 'One row per vendor conversation, with its last message and unread replies. Uses the reader''s own RLS.';

revoke all on public.conversation_summaries from public, anon, authenticated;
grant select on public.conversation_summaries to authenticated;

-- Mark a conversation read up to the newest message the user was shown. A
-- reply that arrives while they're reading stays unread. Never moves back.
-- Also marks that conversation's reply notifications read. Returns whether the
-- conversation is the caller's.
create or replace function public.mark_conversation_read(target_inquiry_vendor_id uuid, up_to timestamptz)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_event_id uuid;
begin
  update public.inquiry_vendors iv
  set last_read_at = greatest(iv.last_read_at, least(up_to, now()))
  from public.inquiries i
  join public.events e on e.id = i.event_id
  where iv.id = target_inquiry_vendor_id
    and i.id = iv.inquiry_id
    and e.owner_id = (select auth.uid())
  returning i.event_id into target_event_id;
  if target_event_id is null then
    return false;
  end if;

  update public.notifications
  set read_at = now()
  where user_id = (select auth.uid())
    and event_id = target_event_id
    and type = 'vendor_reply'
    and link = '/app/events/' || target_event_id || '/hub?conversation=' || target_inquiry_vendor_id
    and read_at is null
    and created_at <= up_to;
  return true;
end;
$$;

revoke execute on function public.mark_conversation_read(uuid, timestamptz) from public, anon;
grant execute on function public.mark_conversation_read(uuid, timestamptz) to authenticated;

-- Same as Slice 17, except the notification opens the vendor's conversation.
-- The hub page redirects ?conversation= to it; the version deployed before
-- this slice ignores the query and still shows Messages.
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
    '/app/events/' || row_event.id || '/hub?conversation=' || row_iv.id
  );

  return query
    select new_message_id, true, row_iv.id, row_event.owner_id, row_event.id, row_event.name, name_of_vendor, new_notification_id;
end;
$$;

revoke execute on function public.record_vendor_reply(text, text, text, text, text, text, text, text, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.record_vendor_reply(text, text, text, text, text, text, text, text, text, text, timestamptz)
  to service_role;
