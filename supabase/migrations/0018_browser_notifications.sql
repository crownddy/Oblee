-- Oblee 0018: user time zones and browser push delivery.
--
-- 0016 could create notifications, but only a service-role dispatcher could
-- turn a due reminder into a row. That left reminders dependent on pg_cron
-- being enabled or an external scheduler being configured. This migration adds
-- a user-scoped dispatcher so an active session can always produce its own due
-- reminders, plus the storage needed to deliver the resulting notifications to
-- a closed browser with Web Push.
--
-- The service role key and VAPID private key never enter the browser. The
-- browser only receives the public VAPID key and its own push endpoint.

-- User time zone ------------------------------------------------------------
alter table public.notification_preferences
  add column if not exists timezone text not null default 'Africa/Lagos';

alter table public.notification_preferences
  drop constraint if exists notification_preferences_timezone_length;
alter table public.notification_preferences
  add constraint notification_preferences_timezone_length
  check (char_length(timezone) between 1 and 64);

create or replace function public.is_valid_timezone(p_timezone text)
returns boolean
language sql
stable
as $$
  select exists (select 1 from pg_timezone_names where name = p_timezone);
$$;

revoke all on function public.is_valid_timezone(text) from public, anon, authenticated;

-- Push delivery bookkeeping --------------------------------------------------
alter table public.notifications
  add column if not exists push_claimed_at timestamptz;
alter table public.notifications
  add column if not exists push_sent_at timestamptz;
alter table public.notifications
  add column if not exists push_attempts integer not null default 0;
alter table public.notifications
  add column if not exists push_error text;

alter table public.notifications
  drop constraint if exists notifications_push_error_length;
alter table public.notifications
  add constraint notifications_push_error_length
  check (push_error is null or char_length(push_error) <= 500);

create index if not exists notifications_push_pending_idx
  on public.notifications (created_at)
  where push_sent_at is null;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_success_at timestamptz,
  last_error text,
  failure_count integer not null default 0,
  constraint push_subscriptions_endpoint_length check (char_length(endpoint) between 10 and 2048),
  constraint push_subscriptions_endpoint_https check (endpoint like 'https://%'),
  constraint push_subscriptions_p256dh_length check (char_length(p256dh) between 10 and 255),
  constraint push_subscriptions_auth_length check (char_length(auth) between 10 and 255),
  constraint push_subscriptions_user_agent_length check (user_agent is null or char_length(user_agent) <= 300),
  constraint push_subscriptions_error_length check (last_error is null or char_length(last_error) <= 500)
);

create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

drop trigger if exists push_subscriptions_set_updated_at on public.push_subscriptions;
create trigger push_subscriptions_set_updated_at
  before update on public.push_subscriptions
  for each row execute function public.set_updated_at();

alter table public.push_subscriptions enable row level security;

drop policy if exists "People read their own push subscriptions" on public.push_subscriptions;
create policy "People read their own push subscriptions"
  on public.push_subscriptions for select
  to authenticated
  using (user_id = auth.uid());

-- There is no insert/update/delete policy. The browser saves a subscription
-- through save_push_subscription() and removes it through
-- delete_push_subscription(); both are SECURITY DEFINER.
revoke all on public.push_subscriptions from anon, authenticated;
-- Only the owner-safe columns are readable. The encryption keys stay private
-- and are used by the service-role sender.
grant select (id, user_id, endpoint, created_at, updated_at, last_success_at, last_error, failure_count)
  on public.push_subscriptions to authenticated;

-- Push bookkeeping is internal. Keep the notification columns the app already
-- reads and hide claim/error details from the API.
revoke select on public.notifications from authenticated;
grant select (id, user_id, kind, title, body, event_id, event_title, dedupe_key, created_at, read_at)
  on public.notifications to authenticated;

-- Preferences RPC ------------------------------------------------------------
create or replace function public.set_notification_preferences(payload jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_day time := nullif(payload ->> 'reminder_day_before_time', '')::time;
  v_event time := nullif(payload ->> 'reminder_event_day_time', '')::time;
  v_timezone text := coalesce(nullif(payload ->> 'timezone', ''), 'Africa/Lagos');
  v_category text;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if v_day is null or v_event is null then
    raise exception 'Choose both reminder times.';
  end if;
  if not public.is_valid_timezone(v_timezone) then
    raise exception 'Choose a valid time zone.';
  end if;

  insert into public.notification_preferences (
    user_id, all_enabled, saved_events_enabled,
    reminder_day_before_time, reminder_event_day_time, timezone
  )
  values (
    v_uid,
    coalesce((payload ->> 'all_enabled')::boolean, true),
    coalesce((payload ->> 'saved_events_enabled')::boolean, true),
    v_day,
    v_event,
    v_timezone
  )
  on conflict (user_id) do update set
    all_enabled = excluded.all_enabled,
    saved_events_enabled = excluded.saved_events_enabled,
    reminder_day_before_time = excluded.reminder_day_before_time,
    reminder_event_day_time = excluded.reminder_event_day_time,
    timezone = excluded.timezone;

  delete from public.notification_category_subscriptions where user_id = v_uid;

  for v_category in
    select jsonb_array_elements_text(coalesce(payload -> 'categories', '[]'::jsonb))
  loop
    insert into public.notification_category_subscriptions (user_id, category)
    values (v_uid, v_category::public.notification_category)
    on conflict (user_id, category) do nothing;
  end loop;
end;
$$;

-- A time-zone change moves the member's reminder clock, so rebuild the unsent
-- reminders the same way a reminder-time change does.
create or replace function public.handle_preference_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.reminder_day_before_time is distinct from old.reminder_day_before_time
     or new.reminder_event_day_time is distinct from old.reminder_event_day_time
     or new.all_enabled is distinct from old.all_enabled
     or new.saved_events_enabled is distinct from old.saved_events_enabled
     or new.timezone is distinct from old.timezone then
    perform public.reschedule_reminders_for_user(new.user_id);
  end if;
  return new;
end;
$$;

-- Reminder recalculation -----------------------------------------------------
-- The event date comes from the event's own timezone; the clock time comes from
-- the member's timezone. That keeps "the day before at 19:00" meaningful for a
-- member outside Nigeria without shifting the event's calendar date.
create or replace function public.reschedule_reminders_for_user_event(p_user_id uuid, p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.ensure_notification_preferences(p_user_id);

  delete from public.event_reminders
  where user_id = p_user_id and event_id = p_event_id and sent_at is null;

  insert into public.event_reminders (user_id, event_id, kind, due_at, schedule_key)
  select
    p_user_id,
    e.id,
    k.kind,
    case k.kind
      when 'day_before' then
        (((e.starts_at at time zone e.timezone)::date - 1) + p.reminder_day_before_time) at time zone p.timezone
      else
        (((e.starts_at at time zone e.timezone)::date) + p.reminder_event_day_time) at time zone p.timezone
    end,
    e.starts_at
  from public.events e
  join public.notification_preferences p on p.user_id = p_user_id
  cross join (values ('day_before'::public.reminder_kind), ('event_day'::public.reminder_kind)) as k(kind)
  where e.id = p_event_id
    and e.status = 'published'
    and p_user_id <> e.organiser_id
    and p.all_enabled
    and p.saved_events_enabled
  on conflict (user_id, event_id, kind, schedule_key) do nothing;
end;
$$;

create or replace function public.reschedule_reminders_for_event(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.event_reminders
  where event_id = p_event_id and sent_at is null;

  insert into public.event_reminders (user_id, event_id, kind, due_at, schedule_key)
  select
    s.user_id,
    e.id,
    k.kind,
    case k.kind
      when 'day_before' then
        (((e.starts_at at time zone e.timezone)::date - 1) + p.reminder_day_before_time) at time zone p.timezone
      else
        (((e.starts_at at time zone e.timezone)::date) + p.reminder_event_day_time) at time zone p.timezone
    end,
    e.starts_at
  from public.events e
  join public.saved_events s on s.event_id = e.id
  join public.notification_preferences p on p.user_id = s.user_id
  cross join (values ('day_before'::public.reminder_kind), ('event_day'::public.reminder_kind)) as k(kind)
  where e.id = p_event_id
    and e.status = 'published'
    and s.user_id <> e.organiser_id
    and p.all_enabled
    and p.saved_events_enabled
  on conflict (user_id, event_id, kind, schedule_key) do nothing;
end;
$$;

create or replace function public.reschedule_reminders_for_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.event_reminders
  where user_id = p_user_id and sent_at is null;

  insert into public.event_reminders (user_id, event_id, kind, due_at, schedule_key)
  select
    s.user_id,
    e.id,
    k.kind,
    case k.kind
      when 'day_before' then
        (((e.starts_at at time zone e.timezone)::date - 1) + p.reminder_day_before_time) at time zone p.timezone
      else
        (((e.starts_at at time zone e.timezone)::date) + p.reminder_event_day_time) at time zone p.timezone
    end,
    e.starts_at
  from public.saved_events s
  join public.events e on e.id = s.event_id
  join public.notification_preferences p on p.user_id = s.user_id
  cross join (values ('day_before'::public.reminder_kind), ('event_day'::public.reminder_kind)) as k(kind)
  where s.user_id = p_user_id
    and e.status = 'published'
    and s.user_id <> e.organiser_id
    and p.all_enabled
    and p.saved_events_enabled
  on conflict (user_id, event_id, kind, schedule_key) do nothing;
end;
$$;

-- User-scoped dispatcher -----------------------------------------------------
-- An active session can materialise its own due reminders without a service
-- role. This is the fallback that keeps reminders working when pg_cron and the
-- external scheduler are not configured.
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
    order by r.due_at
    for update of r skip locked
  loop
    v_kind := case v_row.kind
      when 'day_before' then 'reminder_day_before'::public.notification_kind
      else 'reminder_event_day'::public.notification_kind
    end;
    v_title := case v_row.kind when 'day_before' then 'Tomorrow: ' else 'Today: ' end || v_row.title;
    v_body := case v_row.kind when 'day_before' then 'Reminder: ' else 'Happening today: ' end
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

-- Push claim -----------------------------------------------------------------
-- Claiming makes overlapping scheduler runs take disjoint batches. A crashed
-- run leaves a claim behind; the ten-minute window makes the row claimable
-- again, and push_attempts caps retries.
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
set search_path = public
as $$
  with due as (
    select n.id
    from public.notifications n
    where n.push_sent_at is null
      and n.read_at is null
      and n.push_attempts < 5
      and (n.push_claimed_at is null or n.push_claimed_at < now() - interval '10 minutes')
    order by n.created_at
    limit greatest(p_limit, 0)
    for update skip locked
  )
  update public.notifications n
  set push_claimed_at = now(),
      push_attempts = n.push_attempts + 1
  from due
  where n.id = due.id
  returning n.id, n.user_id, n.kind, n.title, n.body, n.event_id, n.created_at, n.push_attempts;
$$;

-- Push subscription RPCs -----------------------------------------------------
-- The server fetches this URL, so only well-known browser push services are
-- accepted. This blocks an authenticated member from turning the sender into an
-- SSRF primitive against an internal HTTPS host.
create or replace function public.is_allowed_push_endpoint(p_endpoint text)
returns boolean
language sql
immutable
as $$
  select coalesce(
    p_endpoint ~* '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.services\.mozilla\.com|web\.push\.apple\.com|notify\.windows\.com)(/|$)',
    false
  );
$$;

revoke all on function public.is_allowed_push_endpoint(text) from public, anon, authenticated;

create or replace function public.save_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if p_endpoint is null
     or p_endpoint not like 'https://%'
     or char_length(p_endpoint) > 2048
     or not public.is_allowed_push_endpoint(p_endpoint) then
    raise exception 'Invalid push endpoint.';
  end if;
  if p_p256dh is null or char_length(p_p256dh) < 10 or char_length(p_p256dh) > 255 then
    raise exception 'Invalid push key.';
  end if;
  if p_auth is null or char_length(p_auth) < 10 or char_length(p_auth) > 255 then
    raise exception 'Invalid push auth.';
  end if;

  -- A browser endpoint is unguessable and is only ever returned to the browser
  -- that created it. Reassigning it to the signed-in member keeps a shared
  -- browser from delivering the previous member's notifications.
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update set
    user_id = excluded.user_id,
    p256dh = excluded.p256dh,
    auth = excluded.auth,
    user_agent = excluded.user_agent,
    updated_at = now(),
    failure_count = 0,
    last_error = null
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.delete_push_subscription(p_endpoint text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;

  delete from public.push_subscriptions
  where endpoint = p_endpoint and user_id = v_uid;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Grants ---------------------------------------------------------------------
revoke all on function public.set_notification_preferences(jsonb) from public, anon;
revoke all on function public.dispatch_my_due_notifications() from public, anon;
revoke all on function public.claim_pending_notifications(integer) from public, anon, authenticated;
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
revoke all on function public.delete_push_subscription(text) from public, anon;

grant execute on function public.set_notification_preferences(jsonb) to authenticated;
grant execute on function public.dispatch_my_due_notifications() to authenticated;
grant execute on function public.claim_pending_notifications(integer) to service_role;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.delete_push_subscription(text) to authenticated;
