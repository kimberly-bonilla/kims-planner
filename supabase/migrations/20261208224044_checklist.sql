-- Slice 10: editable checklist (CHK-1 to CHK-3).
--
-- Every event starts with the starter (wedding) checklist. The list itself
-- lives in packages/core (STARTER_TASKS) so it's easy to change; the app sends
-- it to seed_starter_tasks(), which copies it into the event exactly once.
-- Events created before this slice are seeded the first time their checklist
-- or dashboard is opened, so no copy of the list is needed here.

-- ---------------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  due_date date check (due_date is null or due_date between date '2000-01-01' and date '2100-12-31'),
  done boolean not null default false,
  -- 'starter' rows came from the starter checklist; everything the user adds is 'custom'.
  source text not null default 'custom' check (source in ('starter', 'custom')),
  -- Keeps the starter list in its intended order when several tasks share a due date.
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.tasks is 'Checklist items for an event. Owner-only via is_event_owner().';

create index tasks_event_id_due_date_idx on public.tasks (event_id, due_date);

create trigger tasks_set_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

alter table public.tasks enable row level security;

create policy "Event owners can read tasks"
  on public.tasks for select
  to authenticated
  using (public.is_event_owner(event_id));

create policy "Event owners can add tasks"
  on public.tasks for insert
  to authenticated
  with check (public.is_event_owner(event_id));

create policy "Event owners can update tasks"
  on public.tasks for update
  to authenticated
  using (public.is_event_owner(event_id))
  with check (public.is_event_owner(event_id));

create policy "Event owners can delete tasks"
  on public.tasks for delete
  to authenticated
  using (public.is_event_owner(event_id));

-- Column privileges: a task can't move to another event, and source,
-- sort_order, ids and timestamps are never set by the client.
revoke all on public.tasks from anon, authenticated;
grant select, delete on public.tasks to authenticated;
grant insert (event_id, title, due_date, done) on public.tasks to authenticated;
grant update (title, due_date, done) on public.tasks to authenticated;

-- ---------------------------------------------------------------------------
-- Starter checklist, copied once per event
-- ---------------------------------------------------------------------------
-- Set when the starter list has been added. Deleting every task later must
-- not bring the list back, so "no tasks" can't be used as the signal.
alter table public.events add column checklist_seeded_at timestamptz;

-- events has a table-wide select grant, so the new column is readable;
-- clients have no update grant on it (only the function below sets it).

/**
 * Adds the starter tasks to an event, once. Returns how many were added
 * (0 if the event already has its starter list).
 *
 * security definer: it must set events.checklist_seeded_at, which clients
 * can't update, and insert source = 'starter'. It checks ownership itself.
 * starter_tasks: [{ "title": text, "due_date": "YYYY-MM-DD" | null, "sort_order": int }, ...]
 */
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

revoke execute on function public.seed_starter_tasks(uuid, jsonb) from public, anon;
grant execute on function public.seed_starter_tasks(uuid, jsonb) to authenticated;
