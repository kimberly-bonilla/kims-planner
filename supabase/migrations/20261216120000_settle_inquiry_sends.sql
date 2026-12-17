-- Fix (Slice 16): an inquiry sent to several vendors could stay "Sending".
--
-- The server records each vendor's result in parallel. Each call checked
-- whether any vendor was still sending before the other call had saved, so
-- neither moved the inquiry on. record_vendor_send now locks the inquiry
-- first, so results for one inquiry are recorded one after another, and the
-- last one settles it. Inquiries already stuck are repaired below.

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
  -- One result at a time per inquiry: lock the inquiry first. Without this,
  -- two vendors recorded at the same moment each saw the other still
  -- "sending", and the inquiry stayed Sending.
  perform 1
  from public.inquiries
  where id = (select inquiry_id from public.inquiry_vendors where id = target_inquiry_vendor_id)
  for update;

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


-- Repair: inquiries left Sending although no vendor is still pending or sending.
update public.inquiries i
set status = case when exists (select 1 from public.inquiry_vendors x where x.inquiry_id = i.id and x.send_status = 'sent') then 'sent' else 'approved' end::public.inquiry_status,
    sent_at = case when exists (select 1 from public.inquiry_vendors x where x.inquiry_id = i.id and x.send_status = 'sent')
                   then coalesce(i.sent_at, (select max(x.sent_at) from public.inquiry_vendors x where x.inquiry_id = i.id))
                   else i.sent_at end
where i.status = 'sending'
  and not exists (select 1 from public.inquiry_vendors x where x.inquiry_id = i.id and x.send_status in ('pending', 'sending'));
