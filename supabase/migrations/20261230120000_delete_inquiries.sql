-- Slice 18c: delete conversations, and inquiries at any stage.
--
-- Both need Premium and an event the user can edit, like every other change
-- to an inquiry. Sending limits live in send_usage, so deleting never gives
-- any back. Both return the vendors' files to remove from storage, which the
-- server does afterwards (users can't write to that bucket).

-- True while an email to one of the inquiry's vendors is going out. A send
-- that never finished stops counting after 10 minutes, like retrying.
create or replace function public.is_inquiry_sending(target_inquiry_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.inquiry_vendors iv
    where iv.inquiry_id = target_inquiry_id
      and iv.send_status = 'sending'
      and coalesce(iv.claimed_at, now()) > now() - interval '10 minutes'
  );
$$;

revoke execute on function public.is_inquiry_sending(uuid) from public, anon, authenticated;

-- Deletes a conversation's messages, files and reply notifications. The
-- vendor stays on the inquiry with its reply address, so a later reply still
-- arrives and starts the conversation again.
create or replace function public.delete_conversation(target_inquiry_vendor_id uuid)
returns table (storage_path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.inquiries;
  paths text[];
begin
  -- Lock the inquiry, so this can't run in the middle of recording a send.
  select i.* into target
  from public.inquiries i
  where i.id = (select iv.inquiry_id from public.inquiry_vendors iv where iv.id = target_inquiry_vendor_id)
  for update;
  if target.id is null or not public.is_event_owner(target.event_id) or not public.can_write_inquiries(target.event_id) then
    raise exception 'inquiry_not_allowed' using errcode = '42501';
  end if;

  select array_agg(a.storage_path) into paths
  from public.message_attachments a
  join public.messages m on m.id = a.message_id
  where m.inquiry_vendor_id = target_inquiry_vendor_id;

  delete from public.messages m where m.inquiry_vendor_id = target_inquiry_vendor_id;
  delete from public.notifications n
  where n.user_id = (select auth.uid())
    and n.type = 'vendor_reply'
    and n.link = '/app/events/' || target.event_id || '/hub?conversation=' || target_inquiry_vendor_id;

  return query select unnest(paths);
end;
$$;

revoke execute on function public.delete_conversation(uuid) from public, anon;
grant execute on function public.delete_conversation(uuid) to authenticated;

-- Deletes an inquiry with its vendors, conversations and notifications.
-- Later replies to it can't be matched to anyone any more.
create or replace function public.delete_inquiry(target_inquiry_id uuid)
returns table (storage_path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.inquiries;
  paths text[];
begin
  select i.* into target from public.inquiries i where i.id = target_inquiry_id for update;
  if target.id is null or not public.is_event_owner(target.event_id) or not public.can_write_inquiries(target.event_id) then
    raise exception 'inquiry_not_allowed' using errcode = '42501';
  end if;
  if public.is_inquiry_sending(target_inquiry_id) then
    raise exception 'inquiry_sending' using errcode = '22023';
  end if;

  select array_agg(a.storage_path) into paths
  from public.message_attachments a
  join public.messages m on m.id = a.message_id
  join public.inquiry_vendors iv on iv.id = m.inquiry_vendor_id
  where iv.inquiry_id = target_inquiry_id;

  delete from public.notifications n
  using public.inquiry_vendors iv
  where iv.inquiry_id = target_inquiry_id
    and n.user_id = (select auth.uid())
    and n.type = 'vendor_reply'
    and n.link = '/app/events/' || target.event_id || '/hub?conversation=' || iv.id;
  -- Vendors, messages and attachments go with it (on delete cascade).
  delete from public.inquiries i where i.id = target_inquiry_id;

  return query select unnest(paths);
end;
$$;

revoke execute on function public.delete_inquiry(uuid) from public, anon;
grant execute on function public.delete_inquiry(uuid) to authenticated;
