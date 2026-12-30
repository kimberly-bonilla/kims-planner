-- Slice 19: compare vendors side by side (CMP-1).
--
-- What the user writes down about each vendor. Always typed by the user:
-- nothing here is filled in from vendors' emails.

create table public.comparison_notes (
  saved_vendor_id uuid primary key references public.saved_vendors (id) on delete cascade,
  -- Free text, so "from $450 + delivery" works.
  price text not null default '' check (char_length(price) <= 200),
  availability text not null default '' check (char_length(availability) <= 500),
  services text not null default '' check (char_length(services) <= 2000),
  notes text not null default '' check (char_length(notes) <= 2000),
  updated_at timestamptz not null default now()
);

comment on table public.comparison_notes is 'The user''s own notes for comparing vendors. Owner-only via the saved vendor''s event; writing needs Premium.';

create trigger comparison_notes_set_updated_at
  before update on public.comparison_notes
  for each row execute function public.set_updated_at();

alter table public.comparison_notes enable row level security;

-- Reading stays possible after Premium ends, like the conversations.
create policy "Event owners can read comparison notes"
  on public.comparison_notes for select
  to authenticated
  using (
    exists (
      select 1 from public.saved_vendors s
      where s.id = comparison_notes.saved_vendor_id and public.is_event_owner(s.event_id)
    )
  );

-- can_write_inquiries: an event the user can edit, and Premium.
create policy "Premium owners can add comparison notes"
  on public.comparison_notes for insert
  to authenticated
  with check (
    exists (
      select 1 from public.saved_vendors s
      where s.id = comparison_notes.saved_vendor_id and public.can_write_inquiries(s.event_id)
    )
  );

create policy "Premium owners can update comparison notes"
  on public.comparison_notes for update
  to authenticated
  using (
    exists (
      select 1 from public.saved_vendors s
      where s.id = comparison_notes.saved_vendor_id and public.can_write_inquiries(s.event_id)
    )
  )
  with check (
    exists (
      select 1 from public.saved_vendors s
      where s.id = comparison_notes.saved_vendor_id and public.can_write_inquiries(s.event_id)
    )
  );

-- Notes can't be moved to another vendor, and leave with the saved vendor.
revoke all on public.comparison_notes from public, anon, authenticated;
grant select on public.comparison_notes to authenticated;
grant insert (saved_vendor_id, price, availability, services, notes) on public.comparison_notes to authenticated;
grant update (price, availability, services, notes) on public.comparison_notes to authenticated;

-- Saves only the fields given (null = leave as it is), so the comparison page
-- and a conversation open in two tabs don't overwrite each other's fields.
-- Runs as the caller: the policies above decide.
create or replace function public.save_comparison_notes(
  target_saved_vendor_id uuid,
  new_price text default null,
  new_availability text default null,
  new_services text default null,
  new_notes text default null
)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.comparison_notes as c (saved_vendor_id, price, availability, services, notes)
  values (
    target_saved_vendor_id,
    coalesce(new_price, ''),
    coalesce(new_availability, ''),
    coalesce(new_services, ''),
    coalesce(new_notes, '')
  )
  on conflict (saved_vendor_id) do update
  set price = coalesce(new_price, c.price),
      availability = coalesce(new_availability, c.availability),
      services = coalesce(new_services, c.services),
      notes = coalesce(new_notes, c.notes);
$$;

revoke execute on function public.save_comparison_notes(uuid, text, text, text, text) from public, anon;
grant execute on function public.save_comparison_notes(uuid, text, text, text, text) to authenticated;

-- Same as Slice 18b, plus the history shown when comparing: how many messages
-- went back and forth (not ones that failed) and when the vendor last replied.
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
  last_message.send_status as last_send_status,
  (
    select count(*)::int
    from public.messages m
    where m.inquiry_vendor_id = iv.id and m.send_status = 'sent'
  ) as message_count,
  (
    select max(m.sent_or_received_at)
    from public.messages m
    where m.inquiry_vendor_id = iv.id and m.direction = 'inbound'
  ) as last_reply_at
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
