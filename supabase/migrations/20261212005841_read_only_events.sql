-- Slice 13b: read-only extra events after Premium ends.
--
-- Premium users can edit every event. Without Premium, a user with several
-- events can edit one of them, the "kept" event, and only read the others.
-- Nothing is deleted. Founder decisions (Dec 11, 2026):
--   - until the user chooses, the kept event is their soonest upcoming event
--     (nearest event_date from today), else the event they created first;
--   - they can choose a different kept event once every 30 days.
--
-- Enforced in the database: every write policy on an event's tables now uses
-- is_event_editable() instead of is_event_owner(), so the mobile app (which
-- writes straight to Supabase) can't get around it either. Reading is
-- unchanged.

-- ---------------------------------------------------------------------------
-- The kept event
-- ---------------------------------------------------------------------------
-- kept_event_id: the event that stays editable without Premium. Set by the
--   user (choose_kept_event) or fixed automatically once Premium has ended
--   (my_kept_event), so the default can't move when an event's date changes.
-- kept_event_chosen_at: when the user last chose; null when it was set
--   automatically. Drives the 30-day rule.
-- Neither column is writable by clients; only the functions below set them.
alter table public.profiles
  add column kept_event_id uuid references public.events (id) on delete set null,
  add column kept_event_chosen_at timestamptz;

-- Both event columns on profiles must point to the user's own events.
create or replace function public.check_active_event_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.active_event_id is not null and not exists (
    select 1 from public.events e where e.id = new.active_event_id and e.owner_id = new.id
  ) then
    raise exception 'active_event_not_owned' using errcode = '42501';
  end if;
  if new.kept_event_id is not null and not exists (
    select 1 from public.events e where e.id = new.kept_event_id and e.owner_id = new.id
  ) then
    raise exception 'kept_event_not_owned' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_active_event_owner() from public, anon, authenticated;

drop trigger profiles_check_active_event on public.profiles;
create trigger profiles_check_active_event
  before insert or update of active_event_id, kept_event_id on public.profiles
  for each row execute function public.check_active_event_owner();

-- The event a user can edit without Premium: their choice, else the soonest
-- upcoming event, else the first one they created. Internal (no client access).
create or replace function public.kept_event_for(target_user_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.kept_event_id from public.profiles p where p.id = target_user_id),
    (select e.id from public.events e
      where e.owner_id = target_user_id and e.event_date >= current_date
      order by e.event_date, e.created_at, e.id
      limit 1),
    (select e.id from public.events e
      where e.owner_id = target_user_id
      order by e.created_at, e.id
      limit 1)
  );
$$;

revoke execute on function public.kept_event_for(uuid) from public, anon, authenticated;

-- Can the signed-in user change this event and its guests, budget, vendors,
-- checklist and calendar? Their own event, and either Premium or the kept one.
create or replace function public.is_event_editable(target_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.events e
    where e.id = target_event_id
      and e.owner_id = (select auth.uid())
      and (public.is_premium(e.owner_id) or e.id = public.kept_event_for(e.owner_id))
  );
$$;

revoke execute on function public.is_event_editable(uuid) from public, anon;
grant execute on function public.is_event_editable(uuid) to authenticated;

-- The signed-in user's kept event, called by the app on every signed-in page.
-- Without Premium and with more than one event, an automatic default is fixed
-- (so it can't move later, e.g. if the kept event's date is changed to the
-- past). With Premium, an automatic choice is cleared, so the soonest
-- upcoming rule applies again if Premium ends later. A choice the user made
-- is kept either way.
create or replace function public.my_kept_event()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  kept uuid;
begin
  if uid is null then
    return null;
  end if;

  if public.is_premium(uid) then
    update public.profiles
      set kept_event_id = null
      where id = uid and kept_event_id is not null and kept_event_chosen_at is null;
  elsif (select count(*) from public.events e where e.owner_id = uid) > 1 then
    update public.profiles
      set kept_event_id = public.kept_event_for(uid)
      where id = uid and kept_event_id is null;
  end if;

  kept := public.kept_event_for(uid);
  return kept;
end;
$$;

revoke execute on function public.my_kept_event() from public, anon;
grant execute on function public.my_kept_event() to authenticated;

-- Choose the event to keep editing. Allowed once every 30 days (an automatic
-- default doesn't count). Choosing the event that is already kept changes
-- nothing.
create or replace function public.choose_kept_event(target_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  chosen_at timestamptz;
begin
  if uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if not exists (select 1 from public.events e where e.id = target_event_id and e.owner_id = uid) then
    raise exception 'event_not_found' using errcode = 'P0002';
  end if;

  -- Lock the profile so two requests at once can't both change it.
  select p.kept_event_chosen_at into chosen_at from public.profiles p where p.id = uid for update;

  if public.kept_event_for(uid) = target_event_id then
    return;
  end if;
  if chosen_at is not null and chosen_at > now() - interval '30 days' then
    raise exception 'kept_event_locked'
      using errcode = 'P0001',
            hint = 'You can choose a different event after ' || (chosen_at + interval '30 days')::text;
  end if;

  update public.profiles
    set kept_event_id = target_event_id, kept_event_chosen_at = now()
    where id = uid;
end;
$$;

revoke execute on function public.choose_kept_event(uuid) from public, anon;
grant execute on function public.choose_kept_event(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Write policies: owner -> editable. Read policies are unchanged.
-- ---------------------------------------------------------------------------
drop policy "Owners can update their events" on public.events;
create policy "Owners can update their editable events"
  on public.events for update
  to authenticated
  using (public.is_event_editable(id))
  with check ((select auth.uid()) = owner_id and public.is_event_editable(id));

drop policy "Event owners can add guests" on public.guests;
drop policy "Event owners can update guests" on public.guests;
drop policy "Event owners can delete guests" on public.guests;
create policy "Event owners can add guests to editable events"
  on public.guests for insert to authenticated
  with check (public.is_event_editable(event_id));
create policy "Event owners can update guests of editable events"
  on public.guests for update to authenticated
  using (public.is_event_editable(event_id)) with check (public.is_event_editable(event_id));
create policy "Event owners can delete guests of editable events"
  on public.guests for delete to authenticated
  using (public.is_event_editable(event_id));

drop policy "Event owners can add budget categories" on public.budget_categories;
drop policy "Event owners can update budget categories" on public.budget_categories;
drop policy "Event owners can delete budget categories" on public.budget_categories;
create policy "Event owners can add budget categories to editable events"
  on public.budget_categories for insert to authenticated
  with check (public.is_event_editable(event_id));
create policy "Event owners can update budget categories of editable events"
  on public.budget_categories for update to authenticated
  using (public.is_event_editable(event_id)) with check (public.is_event_editable(event_id));
create policy "Event owners can delete budget categories of editable events"
  on public.budget_categories for delete to authenticated
  using (public.is_event_editable(event_id));

drop policy "Event owners can add expenses" on public.expenses;
drop policy "Event owners can update expenses" on public.expenses;
drop policy "Event owners can delete expenses" on public.expenses;
create policy "Event owners can add expenses to editable events"
  on public.expenses for insert to authenticated
  with check (public.is_event_editable(event_id));
create policy "Event owners can update expenses of editable events"
  on public.expenses for update to authenticated
  using (public.is_event_editable(event_id)) with check (public.is_event_editable(event_id));
create policy "Event owners can delete expenses of editable events"
  on public.expenses for delete to authenticated
  using (public.is_event_editable(event_id));

drop policy "Event owners can save published vendors" on public.saved_vendors;
drop policy "Event owners can update saved vendors" on public.saved_vendors;
drop policy "Event owners can remove saved vendors" on public.saved_vendors;
-- Only vendors the user can see in the directory can be saved: the
-- sub-select runs under the vendors RLS policies (published, or admin).
create policy "Event owners can save published vendors to editable events"
  on public.saved_vendors for insert to authenticated
  with check (
    public.is_event_editable(event_id)
    and exists (select 1 from public.vendors v where v.id = vendor_id)
  );
create policy "Event owners can update saved vendors of editable events"
  on public.saved_vendors for update to authenticated
  using (public.is_event_editable(event_id)) with check (public.is_event_editable(event_id));
create policy "Event owners can remove saved vendors from editable events"
  on public.saved_vendors for delete to authenticated
  using (public.is_event_editable(event_id));

drop policy "Event owners can add tasks" on public.tasks;
drop policy "Event owners can update tasks" on public.tasks;
drop policy "Event owners can delete tasks" on public.tasks;
create policy "Event owners can add tasks to editable events"
  on public.tasks for insert to authenticated
  with check (public.is_event_editable(event_id));
create policy "Event owners can update tasks of editable events"
  on public.tasks for update to authenticated
  using (public.is_event_editable(event_id)) with check (public.is_event_editable(event_id));
create policy "Event owners can delete tasks of editable events"
  on public.tasks for delete to authenticated
  using (public.is_event_editable(event_id));

drop policy "Event owners can add appointments" on public.appointments;
drop policy "Event owners can update appointments" on public.appointments;
drop policy "Event owners can delete appointments" on public.appointments;
create policy "Event owners can add appointments to editable events"
  on public.appointments for insert to authenticated
  with check (public.is_event_editable(event_id));
create policy "Event owners can update appointments of editable events"
  on public.appointments for update to authenticated
  using (public.is_event_editable(event_id)) with check (public.is_event_editable(event_id));
create policy "Event owners can delete appointments of editable events"
  on public.appointments for delete to authenticated
  using (public.is_event_editable(event_id));

-- ---------------------------------------------------------------------------
-- Functions that write with definer rights check editability themselves.
-- ---------------------------------------------------------------------------
-- Confirm Vendor (Slice 9): unchanged except the read-only check.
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
  if not public.is_event_editable(saved.event_id) then
    raise exception 'event_read_only' using errcode = '42501';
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

-- Starter checklist (Slice 10): a read-only event isn't given one.
create or replace function public.seed_starter_tasks(target_event_id uuid, starter_tasks jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  already timestamptz;
  added integer;
begin
  if not public.is_event_owner(target_event_id) then
    raise exception 'event_not_found' using errcode = 'P0002';
  end if;

  if not public.is_event_editable(target_event_id) then
    return 0;
  end if;

  if jsonb_typeof(starter_tasks) is distinct from 'array'
     or jsonb_array_length(starter_tasks) not between 1 and 100 then
    raise exception 'invalid_starter_tasks' using errcode = '22023';
  end if;

  -- Lock the event row so two page loads at once can't both add the list.
  select e.checklist_seeded_at into already
  from public.events e
  where e.id = target_event_id
  for update;

  if already is not null then
    return 0;
  end if;

  -- The table's check constraints validate every title and date.
  insert into public.tasks (event_id, title, due_date, source, sort_order)
  select target_event_id, t.title, t.due_date, 'starter', coalesce(t.sort_order, 0)
  from jsonb_to_recordset(starter_tasks) as t (title text, due_date date, sort_order integer);
  get diagnostics added = row_count;

  update public.events set checklist_seeded_at = now() where id = target_event_id;

  return added;
end;
$$;
