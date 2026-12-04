-- Slice 5: budget categories and expenses (BUD-1 to BUD-3, roll-up part of BUD-4).
-- Money is numeric(12,2): exact decimal, never floating point. Labelled with
-- the event's currency (CAD or USD), never converted.

-- ---------------------------------------------------------------------------
-- Budget categories (e.g. Venue, Catering, Cake)
-- ---------------------------------------------------------------------------
create table public.budget_categories (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Lets expenses reference (category, event) together, so an expense can
  -- never point at a category from a different event.
  unique (id, event_id)
);

comment on table public.budget_categories is 'Budget groups for an event. Owner-only via is_event_owner().';

-- One "Venue" per event, ignoring case ("venue" = "Venue").
create unique index budget_categories_event_name_key on public.budget_categories (event_id, lower(name));
create index budget_categories_event_order_idx on public.budget_categories (event_id, sort_order, created_at);

create trigger budget_categories_set_updated_at
  before update on public.budget_categories
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Expenses (line items inside a category)
-- ---------------------------------------------------------------------------
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  -- event_id is stored too (it must match the category's event, enforced by
  -- the composite foreign key below) so RLS and queries stay simple.
  event_id uuid not null,
  category_id uuid not null,
  description text not null check (char_length(description) between 1 and 120),
  estimated_cost numeric(12, 2) check (estimated_cost is null or estimated_cost >= 0),
  actual_cost numeric(12, 2) check (actual_cost is null or actual_cost >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (category_id, event_id) references public.budget_categories (id, event_id) on delete cascade
);

comment on table public.expenses is 'Budget line items: estimated and actual cost (BUD-3).';

create index expenses_category_idx on public.expenses (category_id, created_at);
create index expenses_event_idx on public.expenses (event_id);

create trigger expenses_set_updated_at
  before update on public.expenses
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security: event owners only (reuses is_event_owner from Slice 4)
-- ---------------------------------------------------------------------------
alter table public.budget_categories enable row level security;
alter table public.expenses enable row level security;

create policy "Event owners can read budget categories"
  on public.budget_categories for select to authenticated
  using (public.is_event_owner(event_id));
create policy "Event owners can add budget categories"
  on public.budget_categories for insert to authenticated
  with check (public.is_event_owner(event_id));
create policy "Event owners can update budget categories"
  on public.budget_categories for update to authenticated
  using (public.is_event_owner(event_id)) with check (public.is_event_owner(event_id));
create policy "Event owners can delete budget categories"
  on public.budget_categories for delete to authenticated
  using (public.is_event_owner(event_id));

create policy "Event owners can read expenses"
  on public.expenses for select to authenticated
  using (public.is_event_owner(event_id));
create policy "Event owners can add expenses"
  on public.expenses for insert to authenticated
  with check (public.is_event_owner(event_id));
create policy "Event owners can update expenses"
  on public.expenses for update to authenticated
  using (public.is_event_owner(event_id)) with check (public.is_event_owner(event_id));
create policy "Event owners can delete expenses"
  on public.expenses for delete to authenticated
  using (public.is_event_owner(event_id));

-- Column privileges: rows can't be moved to another event; ids and timestamps
-- are never set by the client. Expenses may move between categories of the
-- same event (the composite foreign key keeps the event the same).
revoke all on public.budget_categories from anon, authenticated;
grant select, delete on public.budget_categories to authenticated;
grant insert (event_id, name, sort_order) on public.budget_categories to authenticated;
grant update (name, sort_order) on public.budget_categories to authenticated;

revoke all on public.expenses from anon, authenticated;
grant select, delete on public.expenses to authenticated;
grant insert (event_id, category_id, description, estimated_cost, actual_cost) on public.expenses to authenticated;
grant update (category_id, description, estimated_cost, actual_cost) on public.expenses to authenticated;
