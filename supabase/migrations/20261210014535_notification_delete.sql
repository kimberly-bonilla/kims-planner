-- Users can delete their own notifications (one at a time, or every read one),
-- so the list doesn't grow forever. Still only their own; inserts stay server-only.

create policy "Users can delete their notifications"
  on public.notifications for delete
  to authenticated
  using (user_id = (select auth.uid()));

grant delete on public.notifications to authenticated;
