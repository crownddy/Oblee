-- Oblee 0020: reminder delivery correctness.
--
-- 0016 built the reminder queue, 0018 added the user-scoped dispatcher and
-- Web Push bookkeeping, and 0019 backfilled existing saves. This migration
-- closes three gaps that survive those files:
--
--   1. A reminder created after its own due time (an event saved on the day it
--      happens) was labelled "Tomorrow:" even though the event is today. The
--      heading now follows the event's local calendar date.
--   2. The dispatchers trusted the saved_events delete trigger alone. A row
--      that outlived its save would still alert the member, so both dispatchers
--      now require the save to still exist and prune orphans.
--   3. The pg_cron schedule was only attempted once. Re-assert it here so
--      enabling the extension later does not require re-running 0017.

-- Heading -------------------------------------------------------------------
-- The label is derived from the event date in the event's own time zone, not
-- from the reminder kind. A day-before reminder that materialises late (the
-- member saved the event on the day) must not say "Tomorrow".
create or replace function public.reminder_heading(
  p_starts_at timestamptz,
  p_timezone text
)
returns text
language sql
stable
as $$
  select case
    when (p_starts_at at time zone coalesce(nullif(p_timezone, ''), 'Africa/Lagos'))::date
         > (now() at time zone coalesce(nullif(p_timezone, ''), 'Africa/Lagos'))::date
      then 'Tomorrow: '
      else 'Today: '
  end;
$$;

create or replace function public.reminder_lead(p_starts_at timestamptz, p_timezone text)
returns text
language sql
stable
as $$
  select case
    when (p_starts_at at time zone coalesce(nullif(p_timezone, ''), 'Africa/Lagos'))::date
         > (now() at time zone coalesce(nullif(p_timezone, ''), 'Africa/Lagos'))::date
      then 'Reminder: '
      else 'Happening today: '
  end;
$$;

revoke all on function public.reminder_heading(timestamptz, text) from public, anon, authenticated;
revoke all on function public.reminder_lead(timestamptz, text) from public, anon, authenticated;

-- Service-role dispatcher ----------------------------------------------------
create or replace function public.dispatch_due_notifications(p_limit integer default 500)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row record;
  v_count integer := 0;
  v_kind public.notification_kind;
  v_title text;
  v_body text;
  v_key text;
begin
  -- A reminder for an event that was cancelled, archived or has started can
  -- never be delivered, so it is removed rather than left pending forever.
  delete from public.event_reminders r
  using public.events e
  where r.event_id = e.id
    and r.sent_at is null
    and (e.status <> 'published' or e.starts_at <= now());

  -- A reminder whose save disappeared is dead. The delete trigger handles the
  -- normal path; this catches rows written before that trigger existed.
  delete from public.event_reminders r
  where r.sent_at is null
    and not exists (
      select 1 from public.saved_events s
      where s.user_id = r.user_id and s.event_id = r.event_id
    );

  for v_row in
    select
      r.id, r.user_id, r.event_id, r.kind, r.schedule_key,
      e.title, e.venue, e.city, e.starts_at, e.timezone
    from public.event_reminders r
    join public.events e on e.id = r.event_id
    join public.notification_preferences p on p.user_id = r.user_id
    where r.sent_at is null
      and r.due_at <= now()
      and e.status = 'published'
      and e.starts_at > now()
      and p.all_enabled
      and p.saved_events_enabled
      and exists (
        select 1 from public.saved_events s
        where s.user_id = r.user_id and s.event_id = r.event_id
      )
    order by r.due_at
    limit greatest(p_limit, 0)
    for update of r skip locked
  loop
    v_kind := case v_row.kind
      when 'day_before' then 'reminder_day_before'::public.notification_kind
      else 'reminder_event_day'::public.notification_kind
    end;
    v_title := public.reminder_heading(v_row.starts_at, v_row.timezone) || v_row.title;
    v_body := public.reminder_lead(v_row.starts_at, v_row.timezone)
      || v_row.title
      || ' at ' || to_char(v_row.starts_at at time zone v_row.timezone, 'FMHH12:MI AM')
      || ' · ' || v_row.venue
      || coalesce(', ' || nullif(v_row.city, ''), '');
    v_key := 'reminder:' || v_row.kind::text || ':' || v_row.event_id::text || ':'
      || extract(epoch from v_row.schedule_key)::text;

    insert into public.notifications (user_id, kind, title, body, event_id, event_title, dedupe_key)
    values (
      v_row.user_id,
      v_kind,
      left(v_title, 160),
      left(v_body, 600),
      v_row.event_id,
      left(v_row.title, 200),
      left(v_key, 200)
    )
    on conflict (user_id, dedupe_key) do nothing;

    update public.event_reminders set sent_at = now() where id = v_row.id;
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- User-scoped dispatcher -----------------------------------------------------
create or replace function public.dispatch_my_due_notifications()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row record;
  v_count integer := 0;
  v_kind public.notification_kind;
  v_title text;
  v_body text;
  v_key text;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;

  delete from public.event_reminders r
  using public.events e
  where r.user_id = v_uid
    and r.event_id = e.id
    and r.sent_at is null
    and (e.status <> 'published' or e.starts_at <= now());

  delete from public.event_reminders r
  where r.user_id = v_uid
    and r.sent_at is null
    and not exists (
      select 1 from public.saved_events s
      where s.user_id = r.user_id and s.event_id = r.event_id
    );

  for v_row in
    select
      r.id, r.user_id, r.event_id, r.kind, r.schedule_key,
      e.title, e.venue, e.city, e.starts_at, e.timezone
    from public.event_reminders r
    join public.events e on e.id = r.event_id
    left join public.notification_preferences p on p.user_id = r.user_id
    where r.user_id = v_uid
      and r.sent_at is null
      and r.due_at <= now()
      and e.status = 'published'
      and e.starts_at > now()
      and coalesce(p.all_enabled, true)
      and coalesce(p.saved_events_enabled, true)
      and exists (
        select 1 from public.saved_events s
        where s.user_id = r.user_id and s.event_id = r.event_id
      )
    order by r.due_at
    for update of r skip locked
  loop
    v_kind := case v_row.kind
      when 'day_before' then 'reminder_day_before'::public.notification_kind
      else 'reminder_event_day'::public.notification_kind
    end;
    v_title := public.reminder_heading(v_row.starts_at, v_row.timezone) || v_row.title;
    v_body := public.reminder_lead(v_row.starts_at, v_row.timezone)
      || v_row.title
      || ' at ' || to_char(v_row.starts_at at time zone v_row.timezone, 'FMHH12:MI AM')
      || ' · ' || v_row.venue
      || coalesce(', ' || nullif(v_row.city, ''), '');
    v_key := 'reminder:' || v_row.kind::text || ':' || v_row.event_id::text || ':'
      || extract(epoch from v_row.schedule_key)::text;

    insert into public.notifications (user_id, kind, title, body, event_id, event_title, dedupe_key)
    values (
      v_row.user_id,
      v_kind,
      left(v_title, 160),
      left(v_body, 600),
      v_row.event_id,
      left(v_row.title, 200),
      left(v_key, 200)
    )
    on conflict (user_id, dedupe_key) do nothing;

    update public.event_reminders set sent_at = now() where id = v_row.id;
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- Grants stay exactly as 0018 defined them.
revoke all on function public.dispatch_due_notifications(integer) from public, anon, authenticated;
grant execute on function public.dispatch_due_notifications(integer) to service_role;
revoke all on function public.dispatch_my_due_notifications() from public, anon;
grant execute on function public.dispatch_my_due_notifications() to authenticated;

-- Realtime -------------------------------------------------------------------
-- The in-app popup reads new rows from the publication. Re-assert membership so
-- a project that enabled Realtime after 0019 still receives reminder inserts.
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

-- Scheduler ------------------------------------------------------------------
-- pg_cron is the dependable free scheduler: it runs inside the database, so it
-- cannot be delayed by a CI queue and it needs no service-role key. The
-- extension still has to be enabled once (Dashboard -> Database -> Extensions),
-- because creating it requires project ownership.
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
    raise notice 'pg_cron is not enabled; enable it and re-run this migration to schedule dispatch.';
  end if;
end $$;

-- Diagnostics ----------------------------------------------------------------
-- One read-only call for /api/notifications/diagnostics. It reports which
-- objects exist and whether the scheduler job is registered; it never reads a
-- notification, a subscription or a preference row.
create or replace function public.notification_delivery_report()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pg_cron boolean := exists (select 1 from pg_extension where extname = 'pg_cron');
  v_job boolean := false;
  v_job_active boolean := null;
  v_history boolean := to_regclass('cron.job_run_details') is not null;
  v_last_run_at text := null;
  v_last_run_ok boolean := null;
  v_status text := null;
begin
  if to_regclass('cron.job') is not null then
    begin
      execute $q$select exists (select 1 from cron.job where jobname = 'oblee-dispatch-notifications')$q$
        into v_job;
    exception when others then
      v_job := false;
    end;

    if v_job then
      begin
        execute $q$select active from cron.job where jobname = 'oblee-dispatch-notifications'$q$
          into v_job_active;
      exception when others then
        v_job_active := null;
      end;

      -- cron.job_run_details can be absent, restricted or pruned. Any failure
      -- leaves the history unknown instead of failing the whole report.
      if v_history then
        begin
          execute $q$
            select to_char(d.start_time at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), d.status
            from cron.job_run_details d
            join cron.job j on j.jobid = d.jobid
            where j.jobname = 'oblee-dispatch-notifications'
            order by d.start_time desc
            limit 1
          $q$ into v_last_run_at, v_status;

          v_last_run_ok := case v_status
            when 'succeeded' then true
            when 'failed' then false
            else null
          end;
        exception when others then
          v_history := false;
          v_last_run_at := null;
          v_last_run_ok := null;
        end;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'tables', jsonb_build_object(
      'notifications', to_regclass('public.notifications') is not null,
      'notification_preferences', to_regclass('public.notification_preferences') is not null,
      'notification_category_subscriptions', to_regclass('public.notification_category_subscriptions') is not null,
      'event_reminders', to_regclass('public.event_reminders') is not null,
      'push_subscriptions', to_regclass('public.push_subscriptions') is not null,
      'saved_events', to_regclass('public.saved_events') is not null
    ),
    'columns', jsonb_build_object(
      'notification_preferences.timezone', exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'notification_preferences' and column_name = 'timezone'
      ),
      'notifications.push_claimed_at', exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'notifications' and column_name = 'push_claimed_at'
      ),
      'notifications.push_sent_at', exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'notifications' and column_name = 'push_sent_at'
      ),
      'notifications.push_attempts', exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'notifications' and column_name = 'push_attempts'
      ),
      'notifications.push_error', exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'notifications' and column_name = 'push_error'
      )
    ),
    'functions', jsonb_build_object(
      'dispatch_due_notifications',
        to_regprocedure('public.dispatch_due_notifications(integer)') is not null,
      'dispatch_my_due_notifications',
        to_regprocedure('public.dispatch_my_due_notifications()') is not null,
      'claim_pending_notifications',
        to_regprocedure('public.claim_pending_notifications(integer)') is not null,
      'save_push_subscription',
        to_regprocedure('public.save_push_subscription(text,text,text,text)') is not null,
      'delete_push_subscription',
        to_regprocedure('public.delete_push_subscription(text)') is not null
    ),
    'scheduler', jsonb_build_object(
      'pgCronInstalled', v_pg_cron,
      'jobScheduled', v_job,
      'jobActive', v_job_active,
      'historyAvailable', v_history,
      'lastRunAt', v_last_run_at,
      'lastRunSucceeded', v_last_run_ok
    )
  );
end;
$$;

revoke all on function public.notification_delivery_report() from public, anon, authenticated;
grant execute on function public.notification_delivery_report() to service_role;
