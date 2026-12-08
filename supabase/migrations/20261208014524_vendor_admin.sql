-- Slice 7: admin dashboard for vendor profiles (VND-4).
-- Admins (profiles.is_admin = true, set by hand in SQL only) can read every
-- vendor, including unpublished ones, and add, change or delete vendors.
-- Everyone else keeps the Slice 6 rules: read published vendors, no writes.

-- ---------------------------------------------------------------------------
-- is_admin(): true when the signed-in user's profile is an admin.
-- security definer + empty search_path, like is_event_owner (Slice 4).
-- Users can't make themselves admin: profiles only grants update on display_name.
-- ---------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.is_admin from public.profiles p where p.id = (select auth.uid())),
    false
  );
$$;

revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- ---------------------------------------------------------------------------
-- Admin policies on vendors. Policies of the same kind are OR-ed, so the
-- existing "read published vendors" policy still applies to everyone.
-- (select is_admin()) is evaluated once per statement, not once per row.
-- ---------------------------------------------------------------------------
create policy "Admins can read every vendor"
  on public.vendors for select
  to authenticated
  using ((select public.is_admin()));

create policy "Admins can add vendors"
  on public.vendors for insert
  to authenticated
  with check ((select public.is_admin()));

create policy "Admins can update vendors"
  on public.vendors for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Admins can delete vendors"
  on public.vendors for delete
  to authenticated
  using ((select public.is_admin()));

-- Table privileges for the editable columns. RLS above still limits these to
-- admins; for everyone else every write is refused. id and timestamps are
-- never written by the client.
grant insert (business_name, category, city, contact_email, phone, website, description, is_published)
  on public.vendors to authenticated;
grant update (business_name, category, city, contact_email, phone, website, description, is_published)
  on public.vendors to authenticated;
grant delete on public.vendors to authenticated;
