-- Slice 18b: reply to vendors from inside the hub.
--
-- A reply is saved as a message before it's sent, so a failure shows in the
-- conversation with Retry. The app chooses the message's id once per reply,
-- so sending the same reply twice (a double click, a lost answer) adds one.

alter table public.messages
  -- Everything until now was saved after it was sent or received.
  add column send_status text not null default 'sent' check (send_status in ('sending', 'sent', 'failed')),
  add column claimed_at timestamptz,
  -- The vendor's message this answers.
  add column in_reply_to_message_id uuid references public.messages (id) on delete set null;

create index messages_in_reply_to_idx on public.messages (in_reply_to_message_id) where in_reply_to_message_id is not null;

-- What the server needs to send one saved reply. Internal.
--
-- It goes to the address the vendor last wrote from (they may answer from a
-- different one than the directory's), else where the inquiry went. The ids
-- of the vendor's emails make it join the same thread in their inbox.
create or replace function public.hub_reply_details(target_message_id uuid)
returns table (message_id uuid, to_email text, reply_token text, subject text, body text, in_reply_to text, thread_ids text[], photo_paths text[])
language sql
stable
security definer
set search_path = ''
as $$
  select
    m.id,
    m.to_email,
    iv.reply_token,
    m.subject,
    m.body_text,
    parent.email_message_id,
    coalesce((
      select array_agg(t.email_message_id order by t.sent_or_received_at, t.created_at)
      from (
        select x.email_message_id, x.sent_or_received_at, x.created_at
        from public.messages x
        where x.inquiry_vendor_id = m.inquiry_vendor_id
          and x.direction = 'inbound'
          and x.email_message_id is not null
          and x.sent_or_received_at <= parent.sent_or_received_at
        order by x.sent_or_received_at desc, x.created_at desc
        limit 10
      ) t
    ), '{}'),
    coalesce((
      select array_agg(a.storage_path order by a.storage_path)
      from public.message_attachments a
      where a.message_id = m.id
    ), '{}')
  from public.messages m
  join public.inquiry_vendors iv on iv.id = m.inquiry_vendor_id
  left join public.messages parent on parent.id = m.in_reply_to_message_id
  where m.id = target_message_id;
$$;

revoke execute on function public.hub_reply_details(uuid) from public, anon, authenticated;

-- Saves a reply as "sending" and returns what to send. Counts as one of the
-- day's vendor emails. Returns no row if this reply was already saved.
--
-- Photos are uploaded first, to {user}/{message}/{n}-photo-{n}.jpg. Only
-- their sizes are passed: the paths are worked out here, so a reply can never
-- attach someone else's file.
create or replace function public.start_hub_reply(
  target_inquiry_vendor_id uuid,
  new_message_id uuid,
  reply_body text,
  photo_sizes integer[] default '{}'
)
returns table (message_id uuid, to_email text, reply_token text, subject text, body text, in_reply_to text, thread_ids text[], photo_paths text[])
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  uid uuid := (select auth.uid());
  iv public.inquiry_vendors;
  target_event_id uuid;
  parent public.messages;
  thread_subject text;
  recipient text;
  clean_body text := btrim(coalesce(reply_body, ''), E' \t\r\n');
  photo_count integer := coalesce(cardinality(photo_sizes), 0);
begin
  -- Locked, so the same reply sent twice at once is saved once.
  select * into iv from public.inquiry_vendors where id = target_inquiry_vendor_id for update;
  select i.event_id into target_event_id from public.inquiries i where i.id = iv.inquiry_id;
  if iv.id is null or not public.is_event_owner(target_event_id) or not public.can_write_inquiries(target_event_id) then
    raise exception 'hub_reply_not_allowed' using errcode = '42501';
  end if;
  if char_length(clean_body) not between 1 and 10000 then
    raise exception 'hub_reply_invalid' using errcode = '22023';
  end if;
  if photo_count > 5 or exists (select 1 from unnest(photo_sizes) s where s is null or s not between 1 and 5242880) then
    raise exception 'hub_reply_invalid' using errcode = '22023';
  end if;

  if exists (select 1 from public.messages m where m.id = new_message_id) then
    if exists (select 1 from public.messages m where m.id = new_message_id and m.inquiry_vendor_id = iv.id and m.direction = 'outbound') then
      return;
    end if;
    raise exception 'hub_reply_not_allowed' using errcode = '42501';
  end if;

  select * into parent
  from public.messages m
  where m.inquiry_vendor_id = iv.id and m.direction = 'inbound'
  order by m.sent_or_received_at desc, m.created_at desc
  limit 1;

  -- Keep the thread's subject: mail apps group by it as well.
  select m.subject into thread_subject
  from public.messages m
  where m.inquiry_vendor_id = iv.id and m.subject <> '(no subject)'
  order by (m.id = parent.id) desc nulls last, m.sent_or_received_at
  limit 1;
  if thread_subject is null then
    raise exception 'hub_reply_not_allowed' using errcode = '42501';
  end if;
  if thread_subject !~* '^\s*re\s*:' then
    thread_subject := 'Re: ' || thread_subject;
  end if;

  recipient := case when parent.from_email ~ '^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$' then parent.from_email else iv.vendor_email end;
  if recipient is null then
    raise exception 'hub_reply_not_allowed' using errcode = '42501';
  end if;

  perform public.take_send_quota(uid, 1, 0);

  insert into public.messages (id, inquiry_vendor_id, direction, from_email, to_email, subject, body_text, send_status, claimed_at, in_reply_to_message_id)
  values (new_message_id, iv.id, 'outbound', '', recipient, left(thread_subject, 300), clean_body, 'sending', now(), parent.id);

  insert into public.message_attachments (message_id, storage_path, filename, content_type, size_bytes)
  select new_message_id, uid || '/' || new_message_id || '/' || p.n || '-photo-' || p.n || '.jpg', 'photo-' || p.n || '.jpg', 'image/jpeg', p.size
  from unnest(photo_sizes) with ordinality as p(size, n);

  return query select * from public.hub_reply_details(new_message_id);
end;
$$;

revoke execute on function public.start_hub_reply(uuid, uuid, text, integer[]) from public, anon;
grant execute on function public.start_hub_reply(uuid, uuid, text, integer[]) to authenticated;

-- Claims a failed reply (or one stuck sending for 10 minutes) to try again.
create or replace function public.start_hub_reply_retry(target_message_id uuid)
returns table (message_id uuid, to_email text, reply_token text, subject text, body text, in_reply_to text, thread_ids text[], photo_paths text[])
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  target public.messages;
  target_event_id uuid;
begin
  select * into target from public.messages where id = target_message_id for update;
  select i.event_id into target_event_id
  from public.inquiry_vendors iv
  join public.inquiries i on i.id = iv.inquiry_id
  where iv.id = target.inquiry_vendor_id;
  if target.id is null or not public.is_event_owner(target_event_id) or not public.can_write_inquiries(target_event_id) then
    raise exception 'hub_reply_not_allowed' using errcode = '42501';
  end if;
  if target.direction <> 'outbound'
     or not (target.send_status = 'failed' or (target.send_status = 'sending' and target.claimed_at < now() - interval '10 minutes')) then
    raise exception 'hub_reply_not_retryable' using errcode = '22023';
  end if;

  perform public.take_send_quota((select auth.uid()), 1, 0);
  update public.messages set send_status = 'sending', claimed_at = now() where id = target_message_id;

  return query select * from public.hub_reply_details(target_message_id);
end;
$$;

revoke execute on function public.start_hub_reply_retry(uuid) from public, anon;
grant execute on function public.start_hub_reply_retry(uuid) to authenticated;

-- Server only: records whether a reply went. A failure gives back the day's
-- email. The vendor's status doesn't change (it stays Replied or Confirmed).
create or replace function public.record_hub_reply(target_message_id uuid, succeeded boolean, provider_id text, from_address text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved public.messages;
begin
  update public.messages
  set send_status = case when succeeded then 'sent' else 'failed' end,
      claimed_at = null,
      from_email = left(coalesce(from_address, ''), 400),
      provider_message_id = case when succeeded then provider_id else provider_message_id end,
      sent_or_received_at = case when succeeded then now() else sent_or_received_at end
  where id = target_message_id and direction = 'outbound' and send_status = 'sending'
  returning * into saved;
  if saved.id is null or succeeded then
    return;
  end if;

  update public.send_usage u
  set count = u.count - 1
  from public.inquiry_vendors iv
  join public.inquiries i on i.id = iv.inquiry_id
  join public.events e on e.id = i.event_id
  where iv.id = saved.inquiry_vendor_id
    and u.user_id = e.owner_id
    and u.kind = 'vendor_emails_day'
    and u.period_start = date_trunc('day', now(), 'UTC')
    and u.count > 0;
end;
$$;

revoke execute on function public.record_hub_reply(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.record_hub_reply(uuid, boolean, text, text) to service_role;

-- The list also says when the last message didn't go.
create or replace view public.conversation_summaries
with (security_invoker = true)
as
select
  iv.id,
  iv.inquiry_id,
  i.event_id,
  i.category,
  iv.saved_vendor_id,
  coalesce(iv.vendor_name, v.business_name, 'Vendor') as vendor_name,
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
  ) as unread_count,
  last_message.send_status as last_send_status
from public.inquiry_vendors iv
join public.inquiries i on i.id = iv.inquiry_id
join lateral (
  select m.direction, m.subject, m.body_text, m.sent_or_received_at, m.send_status
  from public.messages m
  where m.inquiry_vendor_id = iv.id
  order by m.sent_or_received_at desc, m.created_at desc
  limit 1
) last_message on true
left join public.saved_vendors sv on sv.id = iv.saved_vendor_id
left join public.vendors v on v.id = sv.vendor_id;
