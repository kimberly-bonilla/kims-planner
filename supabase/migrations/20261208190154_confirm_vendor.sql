-- Slice 9: confirming a vendor highlights its budget line (BUD-4, VST-2,
-- the free half of CNF). Confirming saves the vendor's contact details and
-- flags the matching budget line so the user enters the agreed price. The
-- price is never filled in automatically.

-- ---------------------------------------------------------------------------
-- saved_vendors: when and what was confirmed
-- ---------------------------------------------------------------------------
alter table public.saved_vendors
  add column confirmed_at timestamptz,
  -- The vendor's details at the moment of confirming (business name,
  -- category, city, email, phone, website), kept even if the vendor is later
  -- hidden or deleted from the directory.
  add column confirmed_snapshot jsonb,
  -- Lets expenses reference (saved vendor, event) together, so a budget line
  -- can never point at a saved vendor from a different event.
  add constraint saved_vendors_id_event_key unique (id, event_id);

-- Leaving Confirmed clears the confirmation date (the snapshot is kept).
create or replace function public.saved_vendors_status_changed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status <> 'confirmed' then
    new.confirmed_at := null;
  end if;
  return new;
end;
$$;

create trigger saved_vendors_status_changed
  before update of status on public.saved_vendors
  for each row execute function public.saved_vendors_status_changed();

-- Deleting a vendor from the directory used to remove it from every list
-- (Slice 8). Confirmed vendors are now kept, with their snapshot: the
-- foreign key sets vendor_id to null instead, and this trigger removes the
-- unconfirmed ones first. security definer: an admin deleting a vendor
-- can't otherwise touch other users' saved vendors (RLS).
alter table public.saved_vendors
  alter column vendor_id drop not null,
  drop constraint saved_vendors_vendor_id_fkey,
  add constraint saved_vendors_vendor_id_fkey
    foreign key (vendor_id) references public.vendors (id) on delete set null;

create or replace function public.vendors_before_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.saved_vendors where vendor_id = old.id and status <> 'confirmed';
  return old;
end;
$$;

revoke execute on function public.vendors_before_delete() from public, anon, authenticated;

create trigger vendors_before_delete
  before delete on public.vendors
  for each row execute function public.vendors_before_delete();

-- ---------------------------------------------------------------------------
-- expenses: the "add the price you agreed" flag
-- ---------------------------------------------------------------------------
alter table public.expenses
  add column needs_price boolean not null default false,
  add column source_saved_vendor_id uuid,
  -- Deleting the saved vendor only clears the link (Postgres 15+ column list).
  add constraint expenses_source_saved_vendor_fkey
    foreign key (source_saved_vendor_id, event_id)
    references public.saved_vendors (id, event_id)
    on delete set null (source_saved_vendor_id);

create index expenses_needs_price_idx on public.expenses (event_id) where needs_price;
create index expenses_source_saved_vendor_idx on public.expenses (source_saved_vendor_id)
  where source_saved_vendor_id is not null;

-- Entering the actual cost clears the flag, however it's entered (web,
-- mobile or SQL). Neither column is writable by the client directly: the
-- existing column grants leave them out.
create or replace function public.expenses_clear_needs_price()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.actual_cost is not null then
    new.needs_price := false;
  end if;
  return new;
end;
$$;

create trigger expenses_clear_needs_price
  before update of actual_cost on public.expenses
  for each row execute function public.expenses_clear_needs_price();

-- ---------------------------------------------------------------------------
-- confirm_saved_vendor(): the whole confirmation in one transaction.
--
-- 1. Marks the saved vendor Confirmed, with confirmed_at and a snapshot.
-- 2. Finds its budget line: one already linked to it, or else the only
--    unpriced, unlinked expense in the matching category (budget_category,
--    from the app's fixed vendor → budget mapping, e.g. bakers → "Cake").
-- 3. Flags that line (needs_price) unless its actual cost is already set.
-- 4. With no line (or several to choose from): returns 'needs_line', or with
--    create_budget_line = true, creates the category if needed and a line
--    named after the vendor.
--
-- Returns 'flagged', 'priced' (the linked line already has its actual
-- cost), 'needs_line' or 'created'.
--
-- security definer, because it writes columns the client can't (status
-- snapshot, needs_price, the link). It checks ownership itself first and
-- only ever touches rows of that one event.
-- ---------------------------------------------------------------------------
create or replace function public.confirm_saved_vendor(
  target_saved_vendor_id uuid,
  budget_category text,
  create_budget_line boolean default false
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved public.saved_vendors%rowtype;
  details jsonb;
  category_name text := btrim(coalesce(budget_category, ''));
  target_category uuid;
  target_expense uuid;
  candidate_count integer;
  is_priced boolean;
begin
  select * into saved from public.saved_vendors where id = target_saved_vendor_id for update;
  -- Someone else's (or a missing) saved vendor looks the same: not found.
  if not found or not public.is_event_owner(saved.event_id) then
    raise exception 'Saved vendor not found' using errcode = 'P0002';
  end if;
  if char_length(category_name) not between 1 and 60 then
    raise exception 'Invalid budget category' using errcode = '22023';
  end if;

  -- 1. Confirm, with the vendor's details as they are now (or as last saved
  --    if the vendor has been deleted from the directory).
  select jsonb_build_object(
           'business_name', v.business_name,
           'category', v.category,
           'city', v.city,
           'contact_email', v.contact_email,
           'phone', v.phone,
           'website', v.website)
    into details
    from public.vendors v
   where v.id = saved.vendor_id;

  update public.saved_vendors
     set status = 'confirmed',
         confirmed_at = case when saved.status = 'confirmed' then coalesce(saved.confirmed_at, now()) else now() end,
         confirmed_snapshot = coalesce(details, saved.confirmed_snapshot)
   where id = saved.id;
  details := coalesce(details, saved.confirmed_snapshot);

  -- 2. Its budget line.
  select e.id into target_expense
    from public.expenses e
   where e.source_saved_vendor_id = saved.id
   order by e.created_at
   limit 1;

  if target_expense is null then
    select c.id into target_category
      from public.budget_categories c
     where c.event_id = saved.event_id and lower(c.name) = lower(category_name);

    if target_category is not null then
      select count(*) into candidate_count
        from public.expenses e
       where e.category_id = target_category
         and e.source_saved_vendor_id is null
         and e.actual_cost is null;
      if candidate_count = 1 then
        select e.id into target_expense
          from public.expenses e
         where e.category_id = target_category
           and e.source_saved_vendor_id is null
           and e.actual_cost is null;
      end if;
    end if;
  end if;

  -- 3. Flag it.
  if target_expense is not null then
    update public.expenses
       set source_saved_vendor_id = saved.id,
           needs_price = (actual_cost is null)
     where id = target_expense
     returning not needs_price into is_priced;
    return case when is_priced then 'priced' else 'flagged' end;
  end if;

  -- 4. No single line to use.
  if not create_budget_line then
    return 'needs_line';
  end if;

  if target_category is null then
    insert into public.budget_categories (event_id, name, sort_order)
    values (
      saved.event_id,
      category_name,
      coalesce((select max(c.sort_order) + 1 from public.budget_categories c where c.event_id = saved.event_id), 0)
    )
    returning id into target_category;
  end if;

  insert into public.expenses (event_id, category_id, description, needs_price, source_saved_vendor_id)
  values (
    saved.event_id,
    target_category,
    left(coalesce(details ->> 'business_name', 'Confirmed vendor'), 120),
    true,
    saved.id
  );
  return 'created';
end;
$$;

revoke execute on function public.confirm_saved_vendor(uuid, text, boolean) from public, anon;
grant execute on function public.confirm_saved_vendor(uuid, text, boolean) to authenticated;
