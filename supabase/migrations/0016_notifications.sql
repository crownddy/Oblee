-- Oblee 0016: in-app notifications, preferences, category alerts and reminders.
--
-- Every row is created by a database-controlled operation: SECURITY DEFINER
-- triggers react to event and saved-event writes, and the dispatcher turns due
-- reminders into notifications. The API roles can only read their own rows;
-- there is no INSERT/UPDATE/DELETE grant on any of these tables, so a crafted
-- PostgREST request cannot fabricate a notification.

-- Enums ---------------------------------------------------------------------
do $$ begin
  create type public.notification_kind as enum (
    'reminder_day_before',
    'reminder_event_day',
    'event_updated',
    'event_cancelled',
    'event_archived',
    'category_match'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.notification_category as enum (
    'free_entry',
    'carnival',
    'church',
    'ladies_free',
    'party',
    'music',
    'festival',
    'food'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.reminder_kind as enum ('day_before', 'event_day');
exception when duplicate_object then null; end $$;

-- Tables --------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind public.notification_kind not null,
  title text not null check (char_length(title) between 1 and 160),
  body text not null check (char_length(body) between 1 and 600),
  event_id uuid references public.events (id) on delete set null,
  -- Snapshot so history survives the event being archived, removed or deleted.
  event_title text check (event_title is null or char_length(event_title) <= 200),
  dedupe_key text not null check (char_length(dedupe_key) between 1 and 200),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (user_id, dedupe_key)
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);
create index if not exists notifications_user_unread_idx
  on public.notifications (user_id) where read_at is null;
create index if not exists notifications_event_idx
  on public.notifications (event_id);

create table if not exists public.notification_preferences (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  all_enabled boolean not null default true,
  saved_events_enabled boolean not null default true,
  reminder_day_before_time time not null default '19:00',
  reminder_event_day_time time not null default '08:00',
  updated_at timestamptz not null default now()
);

create table if not exists public.notification_category_subscriptions (
  user_id uuid not null references public.profiles (id) on delete cascade,
  category public.notification_category not null,
  created_at timestamptz not null default now(),
  primary key (user_id, category)
);

create index if not exists notification_category_subscriptions_category_idx
  on public.notification_category_subscriptions (category, user_id);

create table if not exists public.event_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  kind public.reminder_kind not null,
  -- The event start this reminder belongs to. A rescheduled event gets a new
  -- key, so a reminder already sent for the old time is never re-sent for the
  -- new one, while the same schedule is never queued twice.
  schedule_key timestamptz not null,
  due_at timestamptz not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (user_id, event_id, kind, schedule_key)
);

create index if not exists event_reminders_due_idx
  on public.event_reminders (due_at) where sent_at is null;
create index if not exists event_reminders_event_idx
  on public.event_reminders (event_id);

drop trigger if exists notification_preferences_set_updated_at on public.notification_preferences;
create trigger notification_preferences_set_updated_at
  before update on public.notification_preferences
  for each row execute function public.set_updated_at();

-- Preference bootstrap -------------------------------------------------------
create or replace function public.ensure_notification_preferences(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notification_preferences (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;
end;
$$;

create or replace function public.handle_new_profile_notification_preferences()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.ensure_notification_preferences(new.id);
  return new;
end;
$$;

drop trigger if exists profiles_create_notification_preferences on public.profiles;
create trigger profiles_create_notification_preferences
  after insert on public.profiles
  for each row execute function public.handle_new_profile_notification_preferences();

insert into public.notification_preferences (user_id)
select id from public.profiles
on conflict (user_id) do nothing;

-- Classification -------------------------------------------------------------
create or replace function public.notification_category_label(p_category public.notification_category)
returns text
language sql
immutable
as $$
  select case p_category
    when 'free_entry' then 'free entry'
    when 'carnival' then 'carnival'
    when 'church' then 'church events'
    when 'ladies_free' then 'ladies free entry'
    when 'party' then 'parties and nightlife'
    when 'music' then 'music and concerts'
    when 'festival' then 'festivals'
    when 'food' then 'food and social'
  end;
$$;

create or replace function public.notification_categories_for_event(
  p_is_free boolean,
  p_ladies_free boolean,
  p_category public.event_category
)
returns public.notification_category[]
language sql
immutable
as $$
  select coalesce(array_agg(c order by c), '{}'::public.notification_category[])
  from (
    select 'free_entry'::public.notification_category as c where coalesce(p_is_free, false)
    union all select 'ladies_free' where coalesce(p_ladies_free, false)
    union all select 'carnival' where p_category = 'carnival'
    union all select 'church' where p_category = 'church'
    union all select 'party' where p_category in ('party', 'owambe')
    union all select 'music' where p_category in ('music', 'concert')
    union all select 'festival' where p_category = 'festival'
    union all select 'food' where p_category = 'food'
  ) matched;
$$;

-- Reminder recalculation -----------------------------------------------------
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
        (((e.starts_at at time zone e.timezone)::date - 1) + p.reminder_day_before_time) at time zone e.timezone
      else
        (((e.starts_at at time zone e.timezone)::date) + p.reminder_event_day_time) at time zone e.timezone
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
        (((e.starts_at at time zone e.timezone)::date - 1) + p.reminder_day_before_time) at time zone e.timezone
      else
        (((e.starts_at at time zone e.timezone)::date) + p.reminder_event_day_time) at time zone e.timezone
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
        (((e.starts_at at time zone e.timezone)::date - 1) + p.reminder_day_before_time) at time zone e.timezone
      else
        (((e.starts_at at time zone e.timezone)::date) + p.reminder_event_day_time) at time zone e.timezone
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

-- Notification writers -------------------------------------------------------
create or replace function public.insert_saved_event_notifications(
  p_event_id uuid,
  p_event_title text,
  p_organiser_id uuid,
  p_kind public.notification_kind,
  p_title text,
  p_body text,
  p_dedupe_key text
)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.notifications (user_id, kind, title, body, event_id, event_title, dedupe_key)
  select
    s.user_id,
    p_kind,
    left(p_title, 160),
    left(p_body, 600),
    p_event_id,
    left(p_event_title, 200),
    left(p_dedupe_key, 200)
  from public.saved_events s
  left join public.notification_preferences p on p.user_id = s.user_id
  where s.event_id = p_event_id
    and s.user_id <> p_organiser_id
    and coalesce(p.all_enabled, true)
    and coalesce(p.saved_events_enabled, true)
  on conflict (user_id, dedupe_key) do nothing;
$$;

create or replace function public.notify_event_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_changes text[] := '{}';
  v_old_local timestamp;
  v_new_local timestamp;
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    perform public.insert_saved_event_notifications(
      new.id,
      new.title,
      new.organiser_id,
      'event_cancelled'::public.notification_kind,
      'Event cancelled',
      new.title || ' on ' || to_char(new.starts_at at time zone new.timezone, 'Dy DD Mon YYYY')
        || ' has been cancelled by the organiser.',
      'event_cancelled:' || new.id::text || ':'
        || extract(epoch from coalesce(new.cancelled_at, now()))::text
    );
  elsif new.status = 'archived' and old.status is distinct from 'archived' then
    perform public.insert_saved_event_notifications(
      new.id,
      new.title,
      new.organiser_id,
      'event_archived'::public.notification_kind,
      'Event archived',
      new.title || ' has been archived by the organiser and is no longer listed on Oblee.',
      'event_archived:' || new.id::text || ':'
        || extract(epoch from coalesce(new.archived_at, now()))::text
    );
  elsif new.status = 'published' then
    v_old_local := old.starts_at at time zone old.timezone;
    v_new_local := new.starts_at at time zone new.timezone;

    if old.title is distinct from new.title then
      v_changes := array_append(v_changes, 'title changed to ' || new.title);
    end if;
    if v_old_local::date <> v_new_local::date then
      v_changes := array_append(v_changes, 'date changed to ' || to_char(v_new_local, 'Dy DD Mon YYYY'));
    end if;
    if v_old_local::time <> v_new_local::time then
      v_changes := array_append(v_changes, 'start time changed to ' || to_char(v_new_local, 'FMHH12:MI AM'));
    end if;
    if old.venue is distinct from new.venue then
      v_changes := array_append(v_changes, 'venue changed to ' || new.venue);
    end if;
    if old.city is distinct from new.city then
      v_changes := array_append(v_changes, 'city changed to ' || coalesce(new.city, 'not set'));
    end if;
    if old.is_free is distinct from new.is_free then
      v_changes := array_append(v_changes,
        case when new.is_free then 'entry is now free' else 'entry is no longer free' end);
    end if;
    if old.ladies_free is distinct from new.ladies_free then
      v_changes := array_append(v_changes,
        case when new.ladies_free then 'ladies now enter free' else 'ladies no longer enter free' end);
    end if;
    if old.ticket_signature is distinct from new.ticket_signature then
      v_changes := array_append(v_changes, 'ticket information updated');
    end if;

    if cardinality(v_changes) > 0 then
      perform public.insert_saved_event_notifications(
        new.id,
        new.title,
        new.organiser_id,
        'event_updated'::public.notification_kind,
        'Event updated',
        new.title || ': ' || array_to_string(v_changes, '; ') || '.',
        'event_update:' || new.id::text || ':'
          || extract(epoch from new.updated_at)::text
      );
    end if;
  end if;

  if old.starts_at is distinct from new.starts_at
     or old.timezone is distinct from new.timezone
     or old.status is distinct from new.status then
    perform public.reschedule_reminders_for_event(new.id);
  end if;

  return new;
end;
$$;

create or replace function public.notify_new_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_categories public.notification_category[];
  v_labels text;
begin
  if new.status <> 'published' or new.visibility <> 'public' then
    return new;
  end if;

  v_categories := public.notification_categories_for_event(new.is_free, new.ladies_free, new.category);
  if cardinality(v_categories) = 0 then
    return new;
  end if;

  select string_agg(public.notification_category_label(c), ', ' order by c)
  into v_labels
  from unnest(v_categories) as c;

  insert into public.notifications (user_id, kind, title, body, event_id, event_title, dedupe_key)
  select
    matched.user_id,
    'category_match'::public.notification_kind,
    left('New event: ' || new.title, 160),
    left(
      new.title || ' in ' || coalesce(nullif(new.city, ''), new.venue) || ' on '
        || to_char(new.starts_at at time zone new.timezone, 'Dy DD Mon YYYY')
        || ' matches your notification interests (' || v_labels || ').',
      600
    ),
    new.id,
    left(new.title, 200),
    'category_match:' || new.id::text
  from (
    select distinct s.user_id
    from public.notification_category_subscriptions s
    where s.category = any(v_categories)
  ) matched
  left join public.notification_preferences p on p.user_id = matched.user_id
  where matched.user_id <> new.organiser_id
    and coalesce(p.all_enabled, true)
  on conflict (user_id, dedupe_key) do nothing;

  return new;
end;
$$;

-- Triggers -------------------------------------------------------------------
drop trigger if exists events_notify_change on public.events;
create trigger events_notify_change
  after update on public.events
  for each row execute function public.notify_event_change();

drop trigger if exists events_notify_new on public.events;
create trigger events_notify_new
  after insert on public.events
  for each row execute function public.notify_new_event();

create or replace function public.handle_saved_event_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.reschedule_reminders_for_user_event(new.user_id, new.event_id);
  return new;
end;
$$;

create or replace function public.handle_saved_event_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.event_reminders
  where user_id = old.user_id and event_id = old.event_id and sent_at is null;
  return old;
end;
$$;

drop trigger if exists saved_events_schedule_reminders on public.saved_events;
create trigger saved_events_schedule_reminders
  after insert on public.saved_events
  for each row execute function public.handle_saved_event_insert();

drop trigger if exists saved_events_clear_reminders on public.saved_events;
create trigger saved_events_clear_reminders
  after delete on public.saved_events
  for each row execute function public.handle_saved_event_delete();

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
     or new.saved_events_enabled is distinct from old.saved_events_enabled then
    perform public.reschedule_reminders_for_user(new.user_id);
  end if;
  return new;
end;
$$;

drop trigger if exists notification_preferences_reschedule on public.notification_preferences;
create trigger notification_preferences_reschedule
  after update on public.notification_preferences
  for each row execute function public.handle_preference_change();

-- Dispatcher -----------------------------------------------------------------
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
    order by r.due_at
    limit greatest(p_limit, 0)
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

-- Authenticated RPCs ---------------------------------------------------------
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
  v_category text;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if v_day is null or v_event is null then
    raise exception 'Choose both reminder times.';
  end if;

  insert into public.notification_preferences (
    user_id, all_enabled, saved_events_enabled,
    reminder_day_before_time, reminder_event_day_time
  )
  values (
    v_uid,
    coalesce((payload ->> 'all_enabled')::boolean, true),
    coalesce((payload ->> 'saved_events_enabled')::boolean, true),
    v_day,
    v_event
  )
  on conflict (user_id) do update set
    all_enabled = excluded.all_enabled,
    saved_events_enabled = excluded.saved_events_enabled,
    reminder_day_before_time = excluded.reminder_day_before_time,
    reminder_event_day_time = excluded.reminder_event_day_time;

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

create or replace function public.mark_notification_read(p_notification_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;

  update public.notifications
  set read_at = coalesce(read_at, now())
  where id = p_notification_id and user_id = auth.uid();
end;
$$;

create or replace function public.mark_all_notifications_read()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;

  update public.notifications
  set read_at = now()
  where user_id = auth.uid() and read_at is null;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Row Level Security ---------------------------------------------------------
alter table public.notifications enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.notification_category_subscriptions enable row level security;
alter table public.event_reminders enable row level security;

drop policy if exists "People read their own notifications" on public.notifications;
create policy "People read their own notifications"
  on public.notifications for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "People read their own notification preferences" on public.notification_preferences;
create policy "People read their own notification preferences"
  on public.notification_preferences for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "People read their own category subscriptions" on public.notification_category_subscriptions;
create policy "People read their own category subscriptions"
  on public.notification_category_subscriptions for select
  to authenticated
  using (user_id = auth.uid());

-- No insert/update/delete policies: the only write paths are the SECURITY
-- DEFINER functions above. event_reminders is deliberately unreadable.
revoke all on public.notifications from anon, authenticated;
revoke all on public.notification_preferences from anon, authenticated;
revoke all on public.notification_category_subscriptions from anon, authenticated;
revoke all on public.event_reminders from anon, authenticated;

grant select on public.notifications to authenticated;
grant select on public.notification_preferences to authenticated;
grant select on public.notification_category_subscriptions to authenticated;

-- Internal helpers are not callable by API roles; triggers run as the owner.
revoke all on function public.ensure_notification_preferences(uuid) from public, anon, authenticated;
revoke all on function public.notification_category_label(public.notification_category) from public, anon, authenticated;
revoke all on function public.notification_categories_for_event(boolean, boolean, public.event_category) from public, anon, authenticated;
revoke all on function public.reschedule_reminders_for_user_event(uuid, uuid) from public, anon, authenticated;
revoke all on function public.reschedule_reminders_for_event(uuid) from public, anon, authenticated;
revoke all on function public.reschedule_reminders_for_user(uuid) from public, anon, authenticated;
revoke all on function public.insert_saved_event_notifications(uuid, text, uuid, public.notification_kind, text, text, text) from public, anon, authenticated;
revoke all on function public.handle_new_profile_notification_preferences() from public, anon, authenticated;
revoke all on function public.notify_event_change() from public, anon, authenticated;
revoke all on function public.notify_new_event() from public, anon, authenticated;
revoke all on function public.handle_saved_event_insert() from public, anon, authenticated;
revoke all on function public.handle_saved_event_delete() from public, anon, authenticated;
revoke all on function public.handle_preference_change() from public, anon, authenticated;

revoke all on function public.dispatch_due_notifications(integer) from public, anon, authenticated;
grant execute on function public.dispatch_due_notifications(integer) to service_role;

revoke all on function public.set_notification_preferences(jsonb) from public, anon;
revoke all on function public.mark_notification_read(uuid) from public, anon;
revoke all on function public.mark_all_notifications_read() from public, anon;

grant execute on function public.set_notification_preferences(jsonb) to authenticated;
grant execute on function public.mark_notification_read(uuid) to authenticated;
grant execute on function public.mark_all_notifications_read() to authenticated;

-- Realtime is optional: the notification centre still works without it, and the
-- popup simply stays silent. Supabase projects already have this publication.
do $$
begin
  alter publication supabase_realtime add table public.notifications;
exception
  when undefined_object then null;
  when duplicate_object then null;
  when insufficient_privilege then null;
end $$;

-- Supabase Realtime powers the in-app popup. The publication only exists on a
-- Supabase project, so local Postgres and the test harness skip this. Realtime
-- still applies RLS, so a member only receives their own rows.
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
