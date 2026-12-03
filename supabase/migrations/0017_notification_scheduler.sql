-- Oblee 0017: run the reminder dispatcher on a schedule.
--
-- Supabase projects can run pg_cron inside the database, which keeps the job
-- trusted (no service-role key leaves the database) and transactional. The
-- extension is optional here: on a plain Postgres instance the migration only
-- prints a notice, and an operator can call public.dispatch_due_notifications()
-- from any external scheduler instead.
--
-- Manual setup on Supabase:
--   1. Dashboard -> Database -> Extensions -> enable pg_cron.
--   2. Re-run this migration (or execute the cron.schedule statement below).
--   3. Verify with: select * from cron.job where jobname = 'oblee-dispatch-notifications';

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
    exception when others then
      raise notice 'pg_cron extension could not be created: %', sqlerrm;
    end;
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and to_regclass('cron.job') is not null then
    begin
      perform cron.unschedule(jobid)
      from cron.job
      where jobname = 'oblee-dispatch-notifications';
    exception when others then
      null;
    end;

    begin
      perform cron.schedule(
        'oblee-dispatch-notifications',
        '* * * * *',
        'select public.dispatch_due_notifications();'
      );
      raise notice 'Scheduled oblee-dispatch-notifications every minute.';
    exception when others then
      raise notice 'pg_cron scheduling skipped: %', sqlerrm;
    end;
  else
    raise notice 'pg_cron is not installed; run public.dispatch_due_notifications() from an external scheduler.';
  end if;
end $$;
