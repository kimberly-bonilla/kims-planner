-- Slice 15: AI-drafted inquiry email, review, edit, approve (OUT-4, OUT-5).
--
-- The AI writes one email from the inquiry (server only, the OpenAI key never
-- reaches the browser). The user edits it, then approves it: approval copies
-- the user's text, not the AI's, and locks the inquiry. Nothing is sent yet
-- (Slice 16).
--
-- Rules enforced here, not only in the app:
--   * A daily limit on AI drafts per user, counted atomically.
--   * Only the owner's editable drafts get draft text or are approved.
--   * Approval needs a subject, a body and at least one vendor.

-- ---------------------------------------------------------------------------
-- Daily AI usage
-- ---------------------------------------------------------------------------
create table public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('inquiry_draft')),
  count integer not null default 0 check (count >= 0),
  primary key (user_id, day, kind)
);

alter table public.ai_usage enable row level security;

create policy "Users can read their own AI usage"
on public.ai_usage for select to authenticated
using (user_id = (select auth.uid()));

-- Reading only: counts change through the functions below.
grant select on public.ai_usage to authenticated;

-- How many AI uses of each kind a user gets per day (UTC). Mirrored by
-- AI_DAILY_LIMITS in packages/core/src/inquiry-email.ts.
create or replace function public.ai_daily_limit(usage_kind text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case usage_kind when 'inquiry_draft' then 20 end;
$$;

-- Use one of today's AI uses for the signed-in user. True if one was left
-- (and is now used), false if the limit is reached. Atomic, so two requests
-- at once can't both take the last one.
create or replace function public.use_ai_quota(usage_kind text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  daily_limit integer := public.ai_daily_limit(usage_kind);
  used integer;
begin
  if uid is null or daily_limit is null then
    raise exception 'ai_quota_not_allowed' using errcode = '42501';
  end if;

  insert into public.ai_usage as u (user_id, day, kind, count)
  values (uid, (now() at time zone 'utc')::date, usage_kind, 1)
  on conflict (user_id, day, kind) do update
    set count = u.count + 1
    where u.count < daily_limit
  returning u.count into used;

  return used is not null;
end;
$$;

revoke execute on function public.use_ai_quota(text) from public, anon;
grant execute on function public.use_ai_quota(text) to authenticated;

-- Give back a use when the AI call failed, so errors don't eat the limit.
-- Server only (service role): a user calling it could refund forever.
create or replace function public.refund_ai_quota(target_user_id uuid, usage_kind text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.ai_usage
  set count = count - 1
  where user_id = target_user_id
    and day = (now() at time zone 'utc')::date
    and kind = usage_kind
    and count > 0;
$$;

revoke execute on function public.refund_ai_quota(uuid, text) from public, anon, authenticated;
grant execute on function public.refund_ai_quota(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- Draft and approved email
-- ---------------------------------------------------------------------------
-- The draft text is the user's to change (the AI's result is saved as the
-- user, then they edit it). The update policy from Slice 14 already limits
-- this to editable drafts.
grant update (draft_email_subject, draft_email_body) on public.inquiries to authenticated;

-- Approve: store the text the user approved and lock the inquiry.
-- Errors:
--   inquiry_not_allowed (42501)   not the user's editable draft
--   inquiry_email_invalid (22023) subject 1–200 or body 1–10000 characters after trimming
--   inquiry_vendor_count (22023)  no vendors left on the inquiry
create or replace function public.approve_inquiry(target_inquiry_id uuid, subject text, body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean_subject text := btrim(coalesce(subject, ''), E' \t\r\n');
  clean_body text := btrim(coalesce(body, ''), E' \t\r\n');
begin
  -- Lock the row so approval and a concurrent edit can't interleave.
  perform 1 from public.inquiries where id = target_inquiry_id for update;
  if not public.is_inquiry_editable(target_inquiry_id) then
    raise exception 'inquiry_not_allowed' using errcode = '42501';
  end if;
  if char_length(clean_subject) not between 1 and 200 or char_length(clean_body) not between 1 and 10000 then
    raise exception 'inquiry_email_invalid' using errcode = '22023';
  end if;
  if not exists (select 1 from public.inquiry_vendors where inquiry_id = target_inquiry_id) then
    raise exception 'inquiry_vendor_count' using errcode = '22023';
  end if;

  update public.inquiries
  set draft_email_subject = clean_subject,
      draft_email_body = clean_body,
      approved_email_subject = clean_subject,
      approved_email_body = clean_body,
      status = 'approved'
  where id = target_inquiry_id;
end;
$$;

revoke execute on function public.approve_inquiry(uuid, text, text) from public, anon;
grant execute on function public.approve_inquiry(uuid, text, text) to authenticated;
