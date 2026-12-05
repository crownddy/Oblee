-- Oblee 0021: push dispatcher reliability.
--
-- Claiming no longer consumes a delivery attempt. A claim only takes a lease;
-- push_attempts counts dispatch reservations and is incremented by
-- begin_push_attempt immediately before the provider call.
--
-- push_requests counts provider-request attempts the application managed to
-- record. It is an undercount: a process that dies after sending but before
-- settling never records the request. It is never an authoritative network
-- count. One reservation can issue one request per active subscription.
--
-- push_sent_at means "a provider accepted the push and we recorded it". It does
-- not mean a device displayed it.
--
-- Duplicate delivery remains possible: a crash between provider acceptance and
-- settlement leaves the row unsettled, the lease expires and the next worker
-- sends again. Oblee therefore does not promise at-least-once delivery. It
-- promises bounded dispatch effort: at most five reservations per notification.
-- Five settled failures may abandon a notification; five unsettled
-- reservations only mark it exhausted and require operator review.
--
-- The legacy one-argument claim entry point keeps its identity and delegates to
-- the same implementation, so an old application instance keeps working during
-- the rollout and cannot bypass the lease.

-- Columns ---------------------------------------------------------------------
alter table public.notifications
  add column if not exists push_lease_id uuid;
alter table public.notifications
  add column if not exists push_lease_until timestamptz;
alter table public.notifications
  add column if not exists push_next_attempt_at timestamptz;
alter table public.notifications
  add column if not exists push_consecutive_failures integer not null default 0;
alter table public.notifications
  add column if not exists push_needs_review boolean not null default false;
alter table public.notifications
  add column if not exists push_abandoned_at timestamptz;
alter table public.notifications
  add column if not exists push_abandon_reason text;
alter table public.notifications
  add column if not exists push_uncertain_at timestamptz;
alter table public.notifications
  add column if not exists push_requests integer not null default 0;

-- Keep a claim that predates this migration inside its original ten-minute
-- window instead of making it immediately claimable. Guarded so a retry of the
-- migration does not mint new leases.
update public.notifications
   set push_lease_id = pg_catalog.gen_random_uuid(),
       push_lease_until = push_claimed_at + interval '10 minutes'
 where push_lease_until is null
   and push_claimed_at is not null
   and push_sent_at is null;

alter table public.notifications drop constraint if exists notifications_push_lease_pair;
alter table public.notifications
  add constraint notifications_push_lease_pair
  check ((push_lease_id is null) = (push_lease_until is null));

alter table public.notifications drop constraint if exists notifications_push_terminal_exclusive;
alter table public.notifications
  add constraint notifications_push_terminal_exclusive
  check (not (push_sent_at is not null and push_abandoned_at is not null));

alter table public.notifications drop constraint if exists notifications_push_abandon_pair;
alter table public.notifications
  add constraint notifications_push_abandon_pair
  check ((push_abandoned_at is null) = (push_abandon_reason is null));

alter table public.notifications drop constraint if exists notifications_push_abandon_reason_values;
alter table public.notifications
  add constraint notifications_push_abandon_reason_values
  check (push_abandon_reason is null or push_abandon_reason in ('attempts_exhausted', 'operator'));

alter table public.notifications drop constraint if exists notifications_push_counter_values;
alter table public.notifications
  add constraint notifications_push_counter_values
  check (push_attempts >= 0 and push_requests >= 0 and push_consecutive_failures >= 0);

create index if not exists notifications_push_lease_idx
  on public.notifications (push_lease_until)
  where push_lease_until is not null;

create index if not exists notifications_push_next_attempt_idx
  on public.notifications (push_next_attempt_at)
  where push_next_attempt_at is not null;

-- Helpers ---------------------------------------------------------------------
-- The three historical terminal error codes. A row settled with one of these is
-- "intentionally skipped", never "abandoned".
create or replace function public.push_skip_codes()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['event_unsaved', 'preferences_off', 'no_subscriptions']::text[];
$$;

revoke all on function public.push_skip_codes() from public, anon, authenticated;
grant execute on function public.push_skip_codes() to service_role;

create or replace function public.push_backoff(p_attempts integer)
returns interval
language sql
immutable
set search_path = ''
as $$
  select case
    when p_attempts <= 1 then interval '30 seconds'
    when p_attempts = 2 then interval '2 minutes'
    when p_attempts = 3 then interval '10 minutes'
    when p_attempts = 4 then interval '30 minutes'
    else interval '60 minutes'
  end;
$$;

revoke all on function public.push_backoff(integer) from public, anon, authenticated;
grant execute on function public.push_backoff(integer) to service_role;

-- Claiming --------------------------------------------------------------------
-- The single implementation. The legacy and v2 entry points are one-line
-- delegations, so both share the lease predicate and the locking rules.
create or replace function public._claim_pending_notifications_impl(
  p_limit integer,
  p_lease_id uuid,
  p_lease_seconds integer
)
returns table (
  id uuid,
  user_id uuid,
  kind public.notification_kind,
  title text,
  body text,
  event_id uuid,
  created_at timestamptz,
  push_attempts integer
)
language sql
security definer
set search_path = ''
as $$
  with due as (
    select n.id
    from public.notifications n
    where n.push_sent_at is null
      and n.push_abandoned_at is null
      and n.read_at is null
      and n.push_attempts < 5
      and not n.push_needs_review
      and (n.push_lease_until is null or n.push_lease_until < pg_catalog.now())
      and (n.push_next_attempt_at is null or n.push_next_attempt_at <= pg_catalog.now())
    order by n.created_at
    limit greatest(p_limit, 0)
    for update skip locked
  )
  update public.notifications n
     set push_claimed_at = pg_catalog.now(),
         push_lease_id = coalesce(p_lease_id, pg_catalog.gen_random_uuid()),
         push_lease_until = pg_catalog.now()
           + pg_catalog.make_interval(secs => greatest(p_lease_seconds, 1))
    from due
   where n.id = due.id
  returning n.id, n.user_id, n.kind, n.title, n.body, n.event_id, n.created_at, n.push_attempts;
$$;

-- Only the security-definer wrappers (running as the owner) may call this.
revoke all on function public._claim_pending_notifications_impl(integer, uuid, integer)
  from public, anon, authenticated;

-- Legacy entry point: same identity and return type as 0018, so an old
-- application instance resolves to it and gets the same lease behaviour.
create or replace function public.claim_pending_notifications(p_limit integer default 100)
returns table (
  id uuid,
  user_id uuid,
  kind public.notification_kind,
  title text,
  body text,
  event_id uuid,
  created_at timestamptz,
  push_attempts integer
)
language sql
security definer
set search_path = ''
as $$
  select * from public._claim_pending_notifications_impl(
    p_limit, pg_catalog.gen_random_uuid(), 600
  );
$$;

revoke all on function public.claim_pending_notifications(integer) from public, anon, authenticated;
grant execute on function public.claim_pending_notifications(integer) to service_role;

-- New entry point. The caller supplies the lease id so it can fence every later
-- write without changing the claim return type.
create or replace function public.claim_pending_notifications_v2(
  p_limit integer default 100,
  p_lease_id uuid default null,
  p_lease_seconds integer default 600
)
returns table (
  id uuid,
  user_id uuid,
  kind public.notification_kind,
  title text,
  body text,
  event_id uuid,
  created_at timestamptz,
  push_attempts integer
)
language sql
security definer
set search_path = ''
as $$
  select * from public._claim_pending_notifications_impl(
    p_limit, p_lease_id, p_lease_seconds
  );
$$;

revoke all on function public.claim_pending_notifications_v2(integer, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.claim_pending_notifications_v2(integer, uuid, integer)
  to service_role;

-- Attempt reservation ---------------------------------------------------------
-- Increments the reservation counter immediately before the provider call. The
-- lease must still be live: starting new work after expiry is unsafe. The
-- counter is an upper bound on provider calls, not a count of them.
create or replace function public.begin_push_attempt(p_id uuid, p_lease_id uuid)
returns integer
language sql
security definer
set search_path = ''
as $$
  update public.notifications n
     set push_attempts = n.push_attempts + 1
   where n.id = p_id
     and n.push_lease_id = p_lease_id
     and n.push_lease_until is not null
     and n.push_lease_until > pg_catalog.now()
     and n.push_sent_at is null
     and n.push_abandoned_at is null
     and n.push_attempts < 5
  returning n.push_attempts;
$$;

revoke all on function public.begin_push_attempt(uuid, uuid) from public, anon, authenticated;
grant execute on function public.begin_push_attempt(uuid, uuid) to service_role;

-- Settlement ------------------------------------------------------------------
-- Fenced by lease id only. A completed delivery must still be recordable if the
-- lease lapsed while the provider was responding; requiring an unexpired lease
-- here would turn a successful push into a duplicate.
create or replace function public.settle_push_notification(
  p_id uuid,
  p_lease_id uuid,
  p_outcome text,
  p_error text default null,
  p_requests integer default 0
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempts integer;
begin
  if p_outcome is null or p_outcome not in ('delivered', 'skipped', 'failed') then
    raise exception 'settle_push_notification: unknown outcome %', p_outcome;
  end if;

  update public.notifications n
     set push_requests = n.push_requests + greatest(p_requests, 0),
         push_lease_id = null,
         push_lease_until = null,
         push_consecutive_failures = 0,
         push_next_attempt_at = case
           when p_outcome <> 'failed' then null
           when n.push_attempts >= 5 then null
           else pg_catalog.now() + public.push_backoff(n.push_attempts)
         end,
         push_error = case
           when p_outcome = 'delivered' then null
           else pg_catalog.left(p_error, 500)
         end,
         push_sent_at = case
           when p_outcome in ('delivered', 'skipped') then pg_catalog.now()
           else null
         end,
         push_abandoned_at = case
           when p_outcome = 'failed' and n.push_attempts >= 5 then pg_catalog.now()
           else null
         end,
         push_abandon_reason = case
           when p_outcome = 'failed' and n.push_attempts >= 5 then 'attempts_exhausted'
           else null
         end
   where n.id = p_id
     and n.push_lease_id = p_lease_id
     and n.push_sent_at is null
     and n.push_abandoned_at is null
  returning n.push_attempts into v_attempts;

  if v_attempts is not null then
    return 'settled';
  end if;

  if exists (
    select 1
    from public.notifications x
    where x.id = p_id
      and (x.push_sent_at is not null or x.push_abandoned_at is not null)
  ) then
    return 'not_pending';
  end if;

  return 'lease_lost';
end;
$$;

revoke all on function public.settle_push_notification(uuid, uuid, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.settle_push_notification(uuid, uuid, text, text, integer)
  to service_role;

-- Release ---------------------------------------------------------------------
-- The exception path. Never consumes a reservation and never touches
-- push_attempts. A row-level failure schedules a short backoff and, after ten
-- consecutive infrastructure failures, latches the row for review.
create or replace function public.release_push_lease(
  p_id uuid,
  p_lease_id uuid,
  p_error text,
  p_backoff_seconds integer default 60
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.notifications n
     set push_lease_id = null,
         push_lease_until = null,
         push_next_attempt_at = pg_catalog.now()
           + pg_catalog.make_interval(secs => greatest(p_backoff_seconds, 1)),
         push_error = pg_catalog.left(p_error, 500),
         push_consecutive_failures = n.push_consecutive_failures + 1,
         push_needs_review = (n.push_consecutive_failures + 1) >= 10
   where n.id = p_id
     and n.push_lease_id = p_lease_id
     and n.push_sent_at is null
     and n.push_abandoned_at is null;

  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

revoke all on function public.release_push_lease(uuid, uuid, text, integer)
  from public, anon, authenticated;
grant execute on function public.release_push_lease(uuid, uuid, text, integer)
  to service_role;

-- Uncertain outcome -----------------------------------------------------------
-- Best effort: only written when the provider accepted the push but the
-- settlement write failed and a later write succeeds. A row in this state is
-- excluded from claiming so a likely-delivered notification is not resent. If
-- the database is unavailable this cannot be recorded at all, and the row will
-- be retried after its lease expires.
create or replace function public.mark_push_uncertain(
  p_id uuid,
  p_lease_id uuid,
  p_error text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.notifications n
     set push_uncertain_at = pg_catalog.now(),
         push_error = pg_catalog.left(p_error, 500),
         push_lease_id = null,
         push_lease_until = null
   where n.id = p_id
     and n.push_lease_id = p_lease_id
     and n.push_sent_at is null
     and n.push_abandoned_at is null;

  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

revoke all on function public.mark_push_uncertain(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.mark_push_uncertain(uuid, uuid, text) to service_role;

-- Operator recovery -----------------------------------------------------------
create or replace function public.requeue_push_notifications(
  p_ids uuid[] default null,
  p_state text default null,
  p_limit integer default 100
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.notifications n
     set push_attempts = 0,
         push_requests = 0,
         push_consecutive_failures = 0,
         push_needs_review = false,
         push_lease_id = null,
         push_lease_until = null,
         push_next_attempt_at = null,
         push_abandoned_at = null,
         push_abandon_reason = null,
         push_uncertain_at = null,
         push_error = null
   where n.push_sent_at is null
     and n.id in (
       select s.id
       from public.notification_push_state s
       where (
           (p_ids is not null and s.id = any (p_ids))
           or (p_state is not null and s.state = p_state)
         )
         and s.state not in ('provider_accepted', 'skipped', 'in_flight')
       order by s.id
       limit greatest(p_limit, 0)
     );

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.requeue_push_notifications(uuid[], text, integer)
  from public, anon, authenticated;
grant execute on function public.requeue_push_notifications(uuid[], text, integer)
  to service_role;

create or replace function public.abandon_exhausted_push_notifications(
  p_older_than interval default interval '7 days'
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.notifications n
     set push_abandoned_at = pg_catalog.now(),
         push_abandon_reason = 'attempts_exhausted',
         push_error = coalesce(n.push_error, 'exhausted_without_settlement')
   where n.push_sent_at is null
     and n.push_abandoned_at is null
     and n.push_attempts >= 5
     and (n.push_lease_until is null or n.push_lease_until < pg_catalog.now())
     and n.created_at < pg_catalog.now() - p_older_than;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.abandon_exhausted_push_notifications(interval)
  from public, anon, authenticated;
grant execute on function public.abandon_exhausted_push_notifications(interval)
  to service_role;

-- State view ------------------------------------------------------------------
-- Ordered CASE, so every row matches exactly one state. Terminal states are
-- evaluated first: a terminal row that still carries lease metadata (an old
-- application instance settles without clearing the lease) is classified by its
-- terminal outcome, not as in flight.
create or replace view public.notification_push_state as
select
  n.id,
  case
    when n.push_sent_at is not null and n.push_error is null then 'provider_accepted'
    when n.push_sent_at is not null
      and n.push_error = any (public.push_skip_codes()) then 'skipped'
    when n.push_abandoned_at is not null
      and n.push_abandon_reason = 'operator' then 'abandoned_manual'
    when n.push_abandoned_at is not null then 'abandoned_automatic'
    when n.push_sent_at is not null and n.push_error is not null then 'abandoned_automatic'
    when n.push_uncertain_at is not null then 'uncertain'
    when n.push_lease_until is not null and n.push_lease_until > pg_catalog.now() then 'in_flight'
    when n.push_needs_review then 'needs_review'
    when n.push_attempts >= 5 then 'exhausted'
    when n.push_next_attempt_at is not null
      and n.push_next_attempt_at > pg_catalog.now() then 'waiting'
    else 'eligible'
  end as state
from public.notifications n;

-- The view runs with its owner's rights, so it must never be readable by the
-- API roles. Only the server-side dispatcher and diagnostics use it.
revoke all on public.notification_push_state from public, anon, authenticated;
grant select on public.notification_push_state to service_role;

-- Diagnostics report ----------------------------------------------------------
create or replace function public.notification_delivery_report()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pg_cron boolean := exists (
    select 1 from pg_catalog.pg_extension where extname = 'pg_cron'
  );
  v_job boolean := false;
  v_job_active boolean := null;
  v_history boolean := pg_catalog.to_regclass('cron.job_run_details') is not null;
  v_last_run_at text := null;
  v_last_run_ok boolean := null;
  v_status text := null;
begin
  if pg_catalog.to_regclass('cron.job') is not null then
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

      if v_history then
        begin
          execute $q$
            select pg_catalog.to_char(d.start_time at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), d.status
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

  return pg_catalog.jsonb_build_object(
    'tables', pg_catalog.jsonb_build_object(
      'notifications', pg_catalog.to_regclass('public.notifications') is not null,
      'notification_preferences', pg_catalog.to_regclass('public.notification_preferences') is not null,
      'notification_category_subscriptions', pg_catalog.to_regclass('public.notification_category_subscriptions') is not null,
      'event_reminders', pg_catalog.to_regclass('public.event_reminders') is not null,
      'push_subscriptions', pg_catalog.to_regclass('public.push_subscriptions') is not null,
      'saved_events', pg_catalog.to_regclass('public.saved_events') is not null,
      'notification_push_state', pg_catalog.to_regclass('public.notification_push_state') is not null
    ),
    'columns', pg_catalog.jsonb_build_object(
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
      ),
      'notifications.push_lease_id', exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'notifications' and column_name = 'push_lease_id'
      ),
      'notifications.push_lease_until', exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'notifications' and column_name = 'push_lease_until'
      ),
      'notifications.push_next_attempt_at', exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'notifications' and column_name = 'push_next_attempt_at'
      ),
      'notifications.push_consecutive_failures', exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'notifications' and column_name = 'push_consecutive_failures'
      ),
      'notifications.push_needs_review', exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'notifications' and column_name = 'push_needs_review'
      ),
      'notifications.push_abandoned_at', exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'notifications' and column_name = 'push_abandoned_at'
      ),
      'notifications.push_abandon_reason', exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'notifications' and column_name = 'push_abandon_reason'
      ),
      'notifications.push_uncertain_at', exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'notifications' and column_name = 'push_uncertain_at'
      ),
      'notifications.push_requests', exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'notifications' and column_name = 'push_requests'
      )
    ),
    'functions', pg_catalog.jsonb_build_object(
      'dispatch_due_notifications',
        pg_catalog.to_regprocedure('public.dispatch_due_notifications(integer)') is not null,
      'dispatch_my_due_notifications',
        pg_catalog.to_regprocedure('public.dispatch_my_due_notifications()') is not null,
      'claim_pending_notifications',
        pg_catalog.to_regprocedure('public.claim_pending_notifications(integer)') is not null,
      'claim_pending_notifications_v2',
        pg_catalog.to_regprocedure('public.claim_pending_notifications_v2(integer,uuid,integer)') is not null,
      'begin_push_attempt',
        pg_catalog.to_regprocedure('public.begin_push_attempt(uuid,uuid)') is not null,
      'settle_push_notification',
        pg_catalog.to_regprocedure('public.settle_push_notification(uuid,uuid,text,text,integer)') is not null,
      'release_push_lease',
        pg_catalog.to_regprocedure('public.release_push_lease(uuid,uuid,text,integer)') is not null,
      'requeue_push_notifications',
        pg_catalog.to_regprocedure('public.requeue_push_notifications(uuid[],text,integer)') is not null,
      'save_push_subscription',
        pg_catalog.to_regprocedure('public.save_push_subscription(text,text,text,text)') is not null,
      'delete_push_subscription',
        pg_catalog.to_regprocedure('public.delete_push_subscription(text)') is not null
    ),
    'scheduler', pg_catalog.jsonb_build_object(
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
