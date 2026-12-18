-- Record which channels a notification went out on (Slice 17 fix).
--
-- The server emails the user when a vendor replies, then notes "email" on the
-- notification. The notifications table is locked down so only database
-- functions write to it, so the server's direct update was refused (the email
-- itself was sent). This server-only function records it instead. Slices 21b
-- and 25 use it for email and push reminders too.
create or replace function public.mark_notification_sent(target_notification_id uuid, channel text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.notifications
  set channels_sent = array_append(channels_sent, channel)
  where id = target_notification_id
    and channel in ('email', 'push')
    and not (channel = any (channels_sent));
$$;

revoke execute on function public.mark_notification_sent(uuid, text) from public, anon, authenticated;
grant execute on function public.mark_notification_sent(uuid, text) to service_role;
