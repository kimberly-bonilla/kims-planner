-- Slice 13a: Premium subscriptions (PRM-1, PRM-2, INT-1 to INT-4, EVT-1).
--
-- Stripe is the source of truth. Its webhook (server only, service role)
-- records each subscription here through apply_stripe_subscription(). Users
-- can read their own row and nothing else. Premium raises the event limit in
-- the database itself, so it can't be bypassed from the browser or the app.

create table public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  source text not null default 'stripe' check (source in ('stripe', 'revenuecat')),
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  -- App Store / Google Play subscriptions (Slice 24).
  revenuecat_app_user_id text,
  -- Stripe's subscription statuses, plus 'none' before the first checkout.
  status text not null default 'none' check (status in (
    'none', 'incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused'
  )),
  price_interval text check (price_interval in ('month', 'year')),
  currency public.currency_code,
  trial_end timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  -- One free trial per person, ever.
  has_used_trial boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.subscriptions is 'Premium status per user, written only by the Stripe/RevenueCat webhooks (service role).';

create trigger subscriptions_set_updated_at
  before update on public.subscriptions
  for each row execute function public.set_updated_at();

alter table public.subscriptions enable row level security;

create policy "Users can read their subscription"
  on public.subscriptions for select
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.subscriptions from anon, authenticated;
grant select on public.subscriptions to authenticated;
grant select, insert, update, delete on public.subscriptions to service_role;

-- Every webhook received: makes processing idempotent (a replayed event is
-- applied once) and keeps failures visible (NFR-7). Server only.
create table public.webhook_events (
  id text primary key,
  source text not null check (source in ('stripe', 'revenuecat')),
  type text not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error text
);

comment on table public.webhook_events is 'Webhook deliveries, for idempotency and failure tracking. No client access.';

alter table public.webhook_events enable row level security;
revoke all on public.webhook_events from anon, authenticated;
grant select, insert, update, delete on public.webhook_events to service_role;

-- ---------------------------------------------------------------------------
-- Premium: active, trialing, or a payment being retried (past_due). A period
-- that ended more than 3 days ago doesn't count, in case a webhook was missed.
-- Must match isPremium() in packages/core/src/premium.ts.
-- ---------------------------------------------------------------------------
create or replace function public.is_premium(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.subscriptions s
    where s.user_id = target_user_id
      and s.status in ('trialing', 'active', 'past_due')
      and (s.current_period_end is null or s.current_period_end > now() - interval '3 days')
  );
$$;

revoke execute on function public.is_premium(uuid) from public, anon, authenticated;

-- Free: 1 event. Premium: "unlimited" (a generous cap against abuse).
-- Matches FREE_PLAN_EVENT_LIMIT and PREMIUM_EVENT_LIMIT in core.
create or replace function public.max_events_for(user_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select case when public.is_premium(user_id) then 1000 else 1 end;
$$;

revoke execute on function public.max_events_for(uuid) from public, anon, authenticated;

-- Remember a user's Stripe customer (at checkout). Server only.
create or replace function public.set_stripe_customer(target_user_id uuid, customer_id text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.subscriptions (user_id, stripe_customer_id)
  values (target_user_id, customer_id)
  on conflict (user_id) do update set stripe_customer_id = excluded.stripe_customer_id;
$$;

revoke execute on function public.set_stripe_customer(uuid, text) from public, anon, authenticated;
grant execute on function public.set_stripe_customer(uuid, text) to service_role;

-- Record a subscription's current state, fetched fresh from Stripe by the
-- webhook. Server only. A late event about an old, finished subscription
-- never overwrites a newer live one.
create or replace function public.apply_stripe_subscription(
  target_user_id uuid,
  customer_id text,
  subscription_id text,
  new_status text,
  new_interval text,
  new_currency public.currency_code,
  new_trial_end timestamptz,
  new_period_end timestamptz,
  new_cancel_at_period_end boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_row public.subscriptions%rowtype;
begin
  select * into current_row from public.subscriptions where user_id = target_user_id for update;

  if found
     and current_row.stripe_subscription_id is not null
     and current_row.stripe_subscription_id <> subscription_id
     and current_row.status in ('trialing', 'active', 'past_due')
     and new_status not in ('trialing', 'active', 'past_due') then
    return;
  end if;

  insert into public.subscriptions as s (
    user_id, source, stripe_customer_id, stripe_subscription_id, status, price_interval, currency,
    trial_end, current_period_end, cancel_at_period_end, has_used_trial
  )
  values (
    target_user_id, 'stripe', customer_id, subscription_id, new_status, new_interval, new_currency,
    new_trial_end, new_period_end, coalesce(new_cancel_at_period_end, false), new_trial_end is not null
  )
  on conflict (user_id) do update set
    source = 'stripe',
    stripe_customer_id = excluded.stripe_customer_id,
    stripe_subscription_id = excluded.stripe_subscription_id,
    status = excluded.status,
    price_interval = excluded.price_interval,
    currency = excluded.currency,
    trial_end = excluded.trial_end,
    current_period_end = excluded.current_period_end,
    cancel_at_period_end = excluded.cancel_at_period_end,
    has_used_trial = s.has_used_trial or excluded.has_used_trial;
end;
$$;

revoke execute on function public.apply_stripe_subscription(uuid, text, text, text, text, public.currency_code, timestamptz, timestamptz, boolean)
  from public, anon, authenticated;
grant execute on function public.apply_stripe_subscription(uuid, text, text, text, text, public.currency_code, timestamptz, timestamptz, boolean)
  to service_role;

-- Webhook idempotency. Returns true when this delivery should be processed:
-- the first time, or again after a recorded failure. Server only.
create or replace function public.begin_webhook_event(event_id text, event_source text, event_type text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing public.webhook_events%rowtype;
begin
  insert into public.webhook_events (id, source, type)
  values (event_id, event_source, event_type)
  on conflict (id) do nothing;
  if found then
    return true;
  end if;

  select * into existing from public.webhook_events where id = event_id for update;
  -- Already done.
  if existing.processed_at is not null then
    return false;
  end if;
  -- Another delivery is working on it right now (unless it stalled).
  if existing.error is null and existing.received_at > now() - interval '5 minutes' then
    return false;
  end if;

  update public.webhook_events set error = null, received_at = now() where id = event_id;
  return true;
end;
$$;

create or replace function public.finish_webhook_event(event_id text, failure text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.webhook_events
  set processed_at = case when failure is null then now() else null end,
      error = left(failure, 2000)
  where id = event_id;
$$;

revoke execute on function public.begin_webhook_event(text, text, text) from public, anon, authenticated;
revoke execute on function public.finish_webhook_event(text, text) from public, anon, authenticated;
grant execute on function public.begin_webhook_event(text, text, text) to service_role;
grant execute on function public.finish_webhook_event(text, text) to service_role;

-- ---------------------------------------------------------------------------
-- The event the app opens (event switcher). Slice 13b also uses it as the one
-- event that stays editable when Premium lapses.
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column active_event_id uuid references public.events (id) on delete set null;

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
  return new;
end;
$$;

revoke execute on function public.check_active_event_owner() from public, anon, authenticated;

create trigger profiles_check_active_event
  before insert or update of active_event_id on public.profiles
  for each row execute function public.check_active_event_owner();

grant update (active_event_id) on public.profiles to authenticated;
