-- Slice 6: vendor directory, read-only (VND-1, VND-2).
-- Signed-in users can browse published vendor profiles. Nobody can add or
-- change vendors from the browser; the admin dashboard arrives in Slice 7.

create extension if not exists pg_trgm with schema extensions;

-- VND-1: the ten directory categories, in the order the app shows them.
create type public.vendor_category as enum (
  'bakers',
  'photographers',
  'florists',
  'makeup_artists',
  'hairstylists',
  'djs',
  'caterers',
  'venues',
  'decorators',
  'transportation'
);

create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  business_name text not null check (char_length(business_name) between 1 and 120),
  category public.vendor_category not null,
  city text not null check (char_length(city) between 1 and 80),
  contact_email text check (
    contact_email is null
    or (char_length(contact_email) <= 254 and contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
  ),
  phone text check (phone is null or char_length(phone) between 1 and 40),
  -- Only http(s) links, so a profile can never carry a javascript: URL.
  website text check (website is null or (char_length(website) <= 300 and website ~* '^https?://[^\s]+$')),
  description text check (description is null or char_length(description) <= 2000),
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.vendors is 'Vendor directory (VND-1, VND-2). Read-only for signed-in users; published rows only.';

create index vendors_category_city_idx on public.vendors (category, lower(city));
create index vendors_city_idx on public.vendors (lower(city));
-- Substring search over name + description (ILIKE '%word%') uses this trigram index.
create index vendors_search_trgm_idx on public.vendors
  using gin ((business_name || ' ' || coalesce(description, '')) extensions.gin_trgm_ops);

create trigger vendors_set_updated_at
  before update on public.vendors
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security: any signed-in user reads published vendors. No writes.
-- ---------------------------------------------------------------------------
alter table public.vendors enable row level security;

create policy "Signed-in users can read published vendors"
  on public.vendors for select
  to authenticated
  using (is_published);

revoke all on public.vendors from anon, authenticated;
grant select on public.vendors to authenticated;

-- ---------------------------------------------------------------------------
-- search_vendors: filters + text search in one call.
-- security invoker: runs with the caller's rights, so RLS still applies.
-- Parameters arrive as values, never spliced into SQL or PostgREST filters.
-- Every word typed must appear in the name or description (any order, any case).
-- ---------------------------------------------------------------------------
create function public.search_vendors(
  search_text text default null,
  category_filter public.vendor_category default null,
  city_filter text default null,
  page_size integer default 24,
  page_offset integer default 0
)
returns table (
  id uuid,
  business_name text,
  category public.vendor_category,
  city text,
  description text,
  total_count bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with words as (
    -- Escape LIKE wildcards so "%" or "_" are searched for literally.
    select '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern
    from unnest(regexp_split_to_array(btrim(left(coalesce(search_text, ''), 100)), '\s+')) as w
    where w <> ''
  )
  select v.id, v.business_name, v.category, v.city, v.description, count(*) over () as total_count
  from public.vendors v
  where v.is_published
    and (category_filter is null or v.category = category_filter)
    and (city_filter is null or lower(v.city) = lower(city_filter))
    and not exists (
      select 1
      from words
      where not ((v.business_name || ' ' || coalesce(v.description, '')) ilike words.pattern)
    )
  order by lower(v.business_name), v.id
  limit least(greatest(page_size, 1), 100)
  offset greatest(page_offset, 0);
$$;

-- Cities that have at least one published vendor (for the city filter).
create function public.vendor_cities()
returns table (city text)
language sql
stable
security invoker
set search_path = ''
as $$
  select distinct v.city
  from public.vendors v
  where v.is_published
  order by v.city;
$$;

revoke execute on function public.search_vendors(text, public.vendor_category, text, integer, integer) from public, anon;
grant execute on function public.search_vendors(text, public.vendor_category, text, integer, integer) to authenticated;
revoke execute on function public.vendor_cities() from public, anon;
grant execute on function public.vendor_cities() to authenticated;
