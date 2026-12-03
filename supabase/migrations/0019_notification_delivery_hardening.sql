-- Oblee 0019: make sure already-saved events have reminders and that Realtime
-- keeps publishing notification inserts after a project is upgraded.
--
-- 0016 created event_reminders and wired the save trigger, but it did not
-- backfill reminders for events that were already saved when the migration ran.
-- Those members would never receive a reminder until they saved the event
-- again. Rebuild their unsent reminders here with the current preference rules.

do $$
declare
  v_user uuid;
begin
  for v_user in select distinct user_id from public.saved_events loop
    perform public.reschedule_reminders_for_user(v_user);
  end loop;
end $$;

-- 0016 adds notifications to the publication only when the publication already
-- exists. Re-check after an upgrade so enabling Realtime later cannot leave the
-- table outside the publication.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.notifications;
    exception
      when duplicate_object then null;
    end;
  end if;
end $$;
