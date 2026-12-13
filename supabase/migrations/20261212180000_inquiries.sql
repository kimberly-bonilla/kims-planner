-- Slice 14: inquiry builder (OUT-1…OUT-3).
--
-- A Premium user picks several saved vendors from ONE category and builds an
-- inquiry: event details, notes, questions and inspiration photos. This slice
-- saves drafts only; writing (Slice 15) and sending (Slice 16) come later, so
-- the email and sending columns exist but nothing fills them yet.
--
-- Rules enforced here, not only in the app:
--   * Only Premium users change inquiries, and only in events they can edit.
--   * Only drafts change.
--   * One category per inquiry, vendors from the event's own saved list,
--     listed in the directory, with an email address.
--   * At most 10 photos per inquiry, stored privately under the owner's folder.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create type public.inquiry_status as enum ('draft', 'approved', 'sending', 'sent');

-- Every question 1–300 characters. (A check can't use a subquery directly.)
create or replace function public.inquiry_questions_valid(questions text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(bool_and(char_length(btrim(q)) between 1 and 300), true) from unnest(questions) as q;
$$;

create table public.inquiries (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  category public.vendor_category not null,
  -- What the vendors are told: event type, date, city, venue, guest count,
  -- budget. A copy, prefilled from the event and editable per inquiry.
  event_details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(event_details) = 'object' and pg_column_size(event_details) <= 4000),
  notes text not null default '' check (char_length(notes) <= 2000),
  questions text[] not null default '{}'
    check (cardinality(questions) <= 10 and public.inquiry_questions_valid(questions)),
  -- Slice 15 (AI draft, then the text the user approved).
  draft_email_subject text check (char_length(draft_email_subject) <= 200),
  draft_email_body text check (char_length(draft_email_body) <= 10000),
  approved_email_subject text check (char_length(approved_email_subject) <= 200),
  approved_email_body text check (char_length(approved_email_body) <= 10000),
  status public.inquiry_status not null default 'draft',
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index inquiries_event_id_idx on public.inquiries (event_id, created_at desc);

create trigger inquiries_set_updated_at
  before update on public.inquiries
  for each row execute function public.set_updated_at();

-- The vendors one inquiry goes to. reply_token (Slice 16) goes in the
-- Reply-To address so replies find their conversation; 122 random bits.
create table public.inquiry_vendors (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.inquiries (id) on delete cascade,
  -- Removing a vendor from My vendors removes it from drafts. Slice 16
  -- revisits this for vendors that have been contacted.
  saved_vendor_id uuid not null references public.saved_vendors (id) on delete cascade,
  reply_token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  send_status text not null default 'pending' check (send_status in ('pending', 'sent', 'failed')),
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  unique (inquiry_id, saved_vendor_id)
);

create index inquiry_vendors_saved_vendor_id_idx on public.inquiry_vendors (saved_vendor_id);

-- Photos and colour palettes, stored in the private inquiry-attachments
-- bucket at {owner id}/{inquiry id}/{file}.
create table public.inquiry_attachments (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.inquiries (id) on delete cascade,
  storage_path text not null unique check (char_length(storage_path) <= 300),
  kind text not null default 'photo' check (kind in ('photo', 'palette')),
  created_at timestamptz not null default now()
);

create index inquiry_attachments_inquiry_id_idx on public.inquiry_attachments (inquiry_id, created_at);

-- ---------------------------------------------------------------------------
-- Who can do what
-- ---------------------------------------------------------------------------

-- Can the signed-in user change inquiries in this event? Premium (AI Vendor
-- Outreach is a Premium feature) and an event they can edit.
create or replace function public.can_write_inquiries(target_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_event_editable(target_event_id) and public.is_premium((select auth.uid()));
$$;

revoke execute on function public.can_write_inquiries(uuid) from public, anon;
grant execute on function public.can_write_inquiries(uuid) to authenticated;

-- Can the signed-in user change this inquiry? A draft they can write.
create or replace function public.is_inquiry_editable(target_inquiry_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.inquiries i
    where i.id = target_inquiry_id
      and i.status = 'draft'
      and public.can_write_inquiries(i.event_id)
  );
$$;

revoke execute on function public.is_inquiry_editable(uuid) from public, anon;
grant execute on function public.is_inquiry_editable(uuid) to authenticated;

-- Is this the signed-in user's inquiry? (Reading needs no Premium: their
-- drafts are kept if Premium ends.)
create or replace function public.is_inquiry_owner(target_inquiry_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.inquiries i
    join public.events e on e.id = i.event_id
    where i.id = target_inquiry_id
      and e.owner_id = (select auth.uid())
  );
$$;

revoke execute on function public.is_inquiry_owner(uuid) from public, anon;
grant execute on function public.is_inquiry_owner(uuid) to authenticated;

alter table public.inquiries enable row level security;
alter table public.inquiry_vendors enable row level security;
alter table public.inquiry_attachments enable row level security;

-- inquiries: read your own; change and delete drafts you can write. Created
-- only through create_inquiry (so its vendors are checked).
create policy "Owners can read their inquiries"
  on public.inquiries for select to authenticated
  using (public.is_event_owner(event_id));

create policy "Owners can update their draft inquiries"
  on public.inquiries for update to authenticated
  using (status = 'draft' and public.can_write_inquiries(event_id))
  with check (status = 'draft' and public.can_write_inquiries(event_id));

create policy "Owners can delete their draft inquiries"
  on public.inquiries for delete to authenticated
  using (status = 'draft' and public.can_write_inquiries(event_id));

revoke all on public.inquiries from anon, authenticated;
grant select, delete on public.inquiries to authenticated;
-- Only the parts of the draft the user writes. Status, email text and
-- sending are changed by the server in later slices.
grant update (event_details, notes, questions) on public.inquiries to authenticated;

-- inquiry_vendors: read only. Added by create_inquiry, removed with the inquiry.
create policy "Owners can read their inquiry vendors"
  on public.inquiry_vendors for select to authenticated
  using (public.is_inquiry_owner(inquiry_id));

revoke all on public.inquiry_vendors from anon, authenticated;
grant select on public.inquiry_vendors to authenticated;

-- inquiry_attachments: read your own; add and remove on drafts you can write.
-- The file must be in the inquiry's own folder.
create policy "Owners can read their inquiry attachments"
  on public.inquiry_attachments for select to authenticated
  using (public.is_inquiry_owner(inquiry_id));

create policy "Owners can add attachments to their draft inquiries"
  on public.inquiry_attachments for insert to authenticated
  with check (
    public.is_inquiry_editable(inquiry_id)
    and storage_path like (select auth.uid())::text || '/' || inquiry_id::text || '/%'
  );

create policy "Owners can remove attachments from their draft inquiries"
  on public.inquiry_attachments for delete to authenticated
  using (public.is_inquiry_editable(inquiry_id));

revoke all on public.inquiry_attachments from anon, authenticated;
grant select, delete on public.inquiry_attachments to authenticated;
grant insert (inquiry_id, storage_path, kind) on public.inquiry_attachments to authenticated;

-- At most 10 attachments per inquiry (OUT-3). The inquiry row is locked so
-- two uploads at once can't both be the tenth.
create or replace function public.inquiry_attachments_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.inquiries where id = new.inquiry_id for update;
  if (select count(*) from public.inquiry_attachments where inquiry_id = new.inquiry_id) >= 10 then
    raise exception 'inquiry_attachment_limit' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function public.inquiry_attachments_limit() from public, anon, authenticated;

create trigger inquiry_attachments_limit
  before insert on public.inquiry_attachments
  for each row execute function public.inquiry_attachments_limit();

-- ---------------------------------------------------------------------------
-- Creating an inquiry
-- ---------------------------------------------------------------------------

-- Creates a draft inquiry to some of the event's saved vendors, all in one
-- category, and returns its id. The app passes the prefilled details and
-- suggested questions. Raises:
--   inquiry_not_allowed (42501)       not Premium, or not an event they can edit
--   inquiry_vendor_count (22023)      no vendors, or more than 20
--   inquiry_vendor_not_found (P0002)  not saved to this event, not listed, or no email
--   inquiry_mixed_categories (22023)  vendors from more than one category
create or replace function public.create_inquiry(
  target_event_id uuid,
  saved_vendor_ids uuid[],
  details jsonb default '{}'::jsonb,
  initial_questions text[] default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  wanted uuid[];
  found_count integer;
  category_count integer;
  inquiry_category public.vendor_category;
  new_id uuid;
begin
  if not public.can_write_inquiries(target_event_id) then
    raise exception 'inquiry_not_allowed' using errcode = '42501';
  end if;

  select coalesce(array_agg(distinct id), '{}') into wanted from unnest(saved_vendor_ids) as id where id is not null;
  if cardinality(wanted) not between 1 and 20 then
    raise exception 'inquiry_vendor_count' using errcode = '22023';
  end if;

  select count(*), count(distinct v.category), min(v.category::text)::public.vendor_category
    into found_count, category_count, inquiry_category
  from public.saved_vendors s
  join public.vendors v on v.id = s.vendor_id
  where s.id = any (wanted)
    and s.event_id = target_event_id
    and v.is_published
    and v.contact_email is not null;

  if found_count <> cardinality(wanted) then
    raise exception 'inquiry_vendor_not_found' using errcode = 'P0002';
  end if;
  if category_count <> 1 then
    raise exception 'inquiry_mixed_categories' using errcode = '22023';
  end if;

  insert into public.inquiries (event_id, category, event_details, questions)
  values (target_event_id, inquiry_category, coalesce(details, '{}'::jsonb), coalesce(initial_questions, '{}'))
  returning id into new_id;

  insert into public.inquiry_vendors (inquiry_id, saved_vendor_id)
  select new_id, id from unnest(wanted) as id;

  return new_id;
end;
$$;

revoke execute on function public.create_inquiry(uuid, uuid[], jsonb, text[]) from public, anon;
grant execute on function public.create_inquiry(uuid, uuid[], jsonb, text[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Photo storage: a private bucket, images up to 5 MB.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('inquiry-attachments', 'inquiry-attachments', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- May the signed-in user upload this file? It must be at
-- {their id}/{a draft inquiry they can write}/{file}, with room for another
-- attachment.
create or replace function public.can_upload_inquiry_file(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  parts text[] := string_to_array(object_name, '/');
  target uuid;
begin
  if cardinality(parts) <> 3 or parts[1] <> (select auth.uid())::text or parts[3] = '' then
    return false;
  end if;
  if parts[2] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  target := parts[2]::uuid;
  return public.is_inquiry_editable(target)
    and (select count(*) from public.inquiry_attachments where inquiry_id = target) < 10;
end;
$$;

revoke execute on function public.can_upload_inquiry_file(text) from public, anon;
grant execute on function public.can_upload_inquiry_file(text) to authenticated;

-- May the signed-in user delete this file? In their folder, and its inquiry is
-- a draft they can write, or gone (cleaning up after a deleted draft).
create or replace function public.can_delete_inquiry_file(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  parts text[] := string_to_array(object_name, '/');
  target uuid;
begin
  if cardinality(parts) <> 3 or parts[1] <> (select auth.uid())::text then
    return false;
  end if;
  if parts[2] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return true;
  end if;
  target := parts[2]::uuid;
  return public.is_inquiry_editable(target) or not exists (select 1 from public.inquiries where id = target);
end;
$$;

revoke execute on function public.can_delete_inquiry_file(text) from public, anon;
grant execute on function public.can_delete_inquiry_file(text) to authenticated;

create policy "Owners can read their inquiry files"
  on storage.objects for select to authenticated
  using (bucket_id = 'inquiry-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Owners can upload files to their draft inquiries"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'inquiry-attachments' and public.can_upload_inquiry_file(name));

create policy "Owners can delete their inquiry files"
  on storage.objects for delete to authenticated
  using (bucket_id = 'inquiry-attachments' and public.can_delete_inquiry_file(name));
