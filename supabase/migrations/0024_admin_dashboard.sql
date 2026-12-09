-- Oblee 0024: super administrator dashboard.
--
-- Everything an administrator can do here is authorised by the database. The
-- master administrator is identified by the verified email on the Supabase auth
-- session, never by a client-supplied value, and that account cannot be demoted,
-- suspended or deleted through any function, trigger or direct write.
--
-- This file is proposed only: the pull request that carries it does not apply it
-- to any database.

-- 1. Master administrator ----------------------------------------------------

create or replace function public.master_admin_email()
returns text
language sql
immutable
as $$ select 'cloudcrownddy@gmail.com'::text $$;

-- The address is an implementation detail; no API role may read it.
revoke all on function public.master_admin_email() from public, anon, authenticated;

create or replace function public.is_master_user(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user_id is not null and exists (
    select 1
    from auth.users u
    where u.id = p_user_id
      and lower(u.email) = lower(public.master_admin_email())
      and u.email_confirmed_at is not null
  );
$$;

revoke all on function public.is_master_user(uuid) from public, anon, authenticated;

create or replace function public.is_master_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select public.is_master_user(auth.uid()) $$;

revoke all on function public.is_master_admin() from public, anon;
grant execute on function public.is_master_admin() to authenticated;

-- The master administrator is an administrator even if the role column is
-- changed, so a stray update can never lock the owner out.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_master_admin() or exists (
    select 1 from public.profiles where id = auth.uid() and role = 'admin'
  );
$$;

-- Promote the account that already exists, then keep it protected from here on.
alter table public.profiles disable trigger profiles_guard_role;
update public.profiles p
set role = 'admin'
from auth.users u
where u.id = p.id
  and lower(u.email) = lower(public.master_admin_email())
  and p.role <> 'admin';
alter table public.profiles enable trigger profiles_guard_role;

create or replace function public.protect_master_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_master_user(old.id) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'DELETE' then
    raise exception 'The master administrator account cannot be deleted.' using errcode = '42501';
  end if;
  if new.role is distinct from old.role then
    raise exception 'The master administrator role cannot be changed.' using errcode = '42501';
  end if;
  if new.suspended_at is not null and old.suspended_at is null then
    raise exception 'The master administrator cannot be suspended.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_master on public.profiles;
create trigger profiles_protect_master
  before update or delete on public.profiles
  for each row execute function public.protect_master_profile();

-- New sign-ups: the master address is created as an administrator. Every other
-- account still gets attendee or organiser only.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_role public.user_role;
  display_name text;
  raw_dob text;
  dob date;
begin
  raw_dob := nullif(trim(coalesce(new.raw_user_meta_data ->> 'date_of_birth', '')), '');
  if raw_dob is null then
    raise exception 'A date of birth is required. Oblee is for people aged 18 and over.';
  end if;

  begin
    dob := raw_dob::date;
  exception when others then
    raise exception 'Enter a valid date of birth.';
  end;

  if dob > (current_date - interval '18 years')::date then
    raise exception 'You must be at least 18 years old to use Oblee.';
  end if;

  if lower(coalesce(new.email, '')) = lower(public.master_admin_email()) then
    requested_role := 'admin'::public.user_role;
  else
    requested_role := case
      when coalesce(new.raw_user_meta_data ->> 'role', '') = 'organiser' then 'organiser'::public.user_role
      else 'attendee'::public.user_role
    end;
  end if;

  display_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    split_part(coalesce(new.email, 'Oblee member'), '@', 1)
  );

  insert into public.profiles (id, full_name, role, date_of_birth)
  values (new.id, left(display_name, 80), requested_role, dob)
  on conflict (id) do nothing;

  return new;
end;
$$;

-- 2. Account suspension ------------------------------------------------------
-- Suspension is a platform-level block: the account keeps read access, but it
-- cannot publish or edit events and cannot save events. Revoking the Supabase
-- auth session itself needs the Auth admin API, which is deliberately not
-- called from here.

alter table public.profiles add column if not exists suspended_at timestamptz;
alter table public.profiles add column if not exists suspended_reason text;
alter table public.profiles add column if not exists suspended_by uuid references public.profiles (id) on delete set null;

alter table public.profiles drop constraint if exists profiles_suspended_reason_length;
alter table public.profiles add constraint profiles_suspended_reason_length
  check (suspended_reason is null or char_length(suspended_reason) <= 200);

create index if not exists profiles_suspended_idx
  on public.profiles (suspended_at) where suspended_at is not null;
create index if not exists profiles_created_idx
  on public.profiles (created_at);

create or replace function public.is_suspended(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles where id = p_user_id and suspended_at is not null
  );
$$;

revoke all on function public.is_suspended(uuid) from public, anon;
grant execute on function public.is_suspended(uuid) to authenticated;

create or replace function public.guard_suspended_event_writer()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_suspended(new.organiser_id) and not public.is_admin() then
    raise exception 'This account is suspended. Contact Oblee support.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists events_guard_suspended on public.events;
create trigger events_guard_suspended
  before insert or update on public.events
  for each row execute function public.guard_suspended_event_writer();

drop policy if exists "People can save visible events" on public.saved_events;
create policy "People can save visible events"
  on public.saved_events for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and not public.is_suspended()
    and exists (
      select 1 from public.events e
      where e.id = event_id
        and (e.status = 'published' or e.organiser_id = auth.uid())
    )
  );

-- 3. Administrative audit log ------------------------------------------------

create table if not exists public.admin_audit_log (
  id bigserial primary key,
  actor_id uuid,
  actor_email text,
  action text not null check (char_length(action) between 3 and 60),
  target_type text not null check (char_length(target_type) between 1 and 40),
  target_id text,
  detail jsonb not null default '{}'::jsonb,
  result text not null default 'ok' check (result in ('ok', 'refused', 'failed')),
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_created_idx on public.admin_audit_log (created_at desc);
create index if not exists admin_audit_action_idx on public.admin_audit_log (action, created_at desc);

alter table public.admin_audit_log enable row level security;

drop policy if exists "Admins can read the audit log" on public.admin_audit_log;
create policy "Admins can read the audit log"
  on public.admin_audit_log for select
  to authenticated
  using (public.is_admin());

revoke all on public.admin_audit_log from anon, authenticated;
grant select on public.admin_audit_log to authenticated;

-- Internal helper. It is not granted to any API role, so the only way to write
-- a row is through a SECURITY DEFINER function below.
create or replace function public.log_admin_action(
  p_action text,
  p_target_type text,
  p_target_id text,
  p_detail jsonb default '{}'::jsonb,
  p_result text default 'ok'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_email text;
begin
  if v_actor is not null then
    select email into v_email from auth.users where id = v_actor;
  end if;

  insert into public.admin_audit_log (actor_id, actor_email, action, target_type, target_id, detail, result)
  values (
    v_actor,
    v_email,
    left(p_action, 60),
    left(p_target_type, 40),
    left(p_target_id, 200),
    coalesce(p_detail, '{}'::jsonb),
    case when p_result in ('ok', 'refused', 'failed') then p_result else 'ok' end
  );
end;
$$;

revoke all on function public.log_admin_action(text, text, text, jsonb, text) from public, anon, authenticated;

-- 4. Role and suspension management ------------------------------------------

create or replace function public.set_user_role(p_user_id uuid, p_role public.user_role)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'You cannot change your own role.';
  end if;
  if public.is_master_user(p_user_id) then
    raise exception 'The master administrator role cannot be changed.' using errcode = '42501';
  end if;

  update public.profiles set role = p_role where id = p_user_id;
  if not found then
    raise exception 'Account not found.';
  end if;

  perform public.log_admin_action(
    'user.role',
    'user',
    p_user_id::text,
    jsonb_build_object('role', p_role),
    'ok'
  );
end;
$$;

create or replace function public.set_user_suspended(
  p_user_id uuid,
  p_suspended boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'You cannot suspend your own account.';
  end if;
  if public.is_master_user(p_user_id) then
    raise exception 'The master administrator cannot be suspended.' using errcode = '42501';
  end if;

  update public.profiles
  set suspended_at = case when p_suspended then now() else null end,
      suspended_reason = case when p_suspended then nullif(left(coalesce(p_reason, ''), 200), '') else null end,
      suspended_by = case when p_suspended then auth.uid() else null end
  where id = p_user_id;

  if not found then
    raise exception 'Account not found.';
  end if;

  perform public.log_admin_action(
    case when p_suspended then 'user.suspend' else 'user.restore' end,
    'user',
    p_user_id::text,
    jsonb_build_object('reason', coalesce(p_reason, '')),
    'ok'
  );
end;
$$;

revoke all on function public.set_user_suspended(uuid, boolean, text) from public, anon;
grant execute on function public.set_user_suspended(uuid, boolean, text) to authenticated;

-- 5. User directory ----------------------------------------------------------

drop function if exists public.admin_list_users();

-- The original function returned a table of five columns and the existing
-- suites read it that way, so the shape is preserved and extended rather than
-- replaced. total_count repeats the filtered total on every row so the UI can
-- page without a second query.
create or replace function public.admin_list_users(
  p_search text default null,
  p_role public.user_role default null,
  p_status text default 'all',
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  id uuid,
  full_name text,
  email text,
  role public.user_role,
  created_at timestamptz,
  age_verified boolean,
  suspended_at timestamptz,
  suspended_reason text,
  last_sign_in_at timestamptz,
  is_master boolean,
  event_count bigint,
  reports_against bigint,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(trim(coalesce(p_search, '')), '');
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.full_name,
    coalesce(u.email, '') as email,
    p.role,
    p.created_at,
    (p.date_of_birth is not null) as age_verified,
    p.suspended_at,
    p.suspended_reason,
    (to_jsonb(u) ->> 'last_sign_in_at')::timestamptz as last_sign_in_at,
    public.is_master_user(p.id) as is_master,
    (select count(*) from public.events e where e.organiser_id = p.id) as event_count,
    (select count(*) from public.event_reports r
      where r.event_id in (select e2.id from public.events e2 where e2.organiser_id = p.id)) as reports_against,
    count(*) over () as total_count
  from public.profiles p
  left join auth.users u on u.id = p.id
  where (v_search is null or p.full_name ilike '%' || v_search || '%' or u.email ilike '%' || v_search || '%')
    and (p_role is null or p.role = p_role)
    and (
      coalesce(p_status, 'all') = 'all'
      or (p_status = 'suspended' and p.suspended_at is not null)
      or (p_status = 'active' and p.suspended_at is null)
      or (p_status = 'admin' and p.role = 'admin')
      or (p_status = 'organiser' and p.role = 'organiser')
      or (p_status = 'attendee' and p.role = 'attendee')
    )
  order by p.created_at desc
  limit v_limit offset v_offset;
end;
$$;

revoke all on function public.admin_list_users(text, public.user_role, text, integer, integer) from public, anon;
grant execute on function public.admin_list_users(text, public.user_role, text, integer, integer) to authenticated;

create or replace function public.admin_user_detail(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile jsonb;
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'id', p.id,
    'fullName', p.full_name,
    'email', coalesce(u.email, ''),
    'role', p.role,
    'createdAt', p.created_at,
    'lastSignInAt', (to_jsonb(u) ->> 'last_sign_in_at')::timestamptz,
    'emailConfirmedAt', u.email_confirmed_at,
    'suspendedAt', p.suspended_at,
    'suspendedReason', p.suspended_reason,
    'ageVerified', p.date_of_birth is not null,
    'isMaster', public.is_master_user(p.id),
    'eventCount', (select count(*) from public.events e where e.organiser_id = p.id),
    'savedCount', (select count(*) from public.saved_events s where s.user_id = p.id),
    'reportCount', (select count(*) from public.event_reports r where r.reporter_id = p.id),
    'notifications', (select count(*) from public.notifications n where n.user_id = p.id),
    'unread', (select count(*) from public.notifications n where n.user_id = p.id and n.read_at is null)
  )
  into v_profile
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.id = p_user_id;

  if v_profile is null then
    return null;
  end if;

  return v_profile || jsonb_build_object(
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'title', e.title, 'status', e.status, 'startsAt', e.starts_at, 'createdAt', e.created_at
      ) order by e.created_at desc)
      from public.events e where e.organiser_id = p_user_id
    ), '[]'::jsonb),
    'recentAudit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'action', a.action, 'result', a.result, 'detail', a.detail,
        'createdAt', a.created_at, 'actorEmail', a.actor_email
      ) order by a.created_at desc)
      from public.admin_audit_log a
      where a.target_type = 'user' and a.target_id = p_user_id::text
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.admin_user_detail(uuid) from public, anon;
grant execute on function public.admin_user_detail(uuid) to authenticated;

-- 6. Event directory ---------------------------------------------------------

create or replace function public.admin_list_events(
  p_status public.event_status default null,
  p_search text default null,
  p_category public.event_category default null,
  p_city text default null,
  p_free boolean default null,
  p_from date default null,
  p_to date default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(trim(coalesce(p_search, '')), '');
  v_city text := nullif(trim(coalesce(p_city, '')), '');
  v_rows jsonb;
  v_total integer;
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;

  with base as (
    select
      e.id,
      e.title,
      e.status,
      e.category,
      e.city,
      e.venue,
      e.starts_at,
      e.created_at,
      e.is_free,
      e.visibility,
      e.organiser_id,
      coalesce(pr.full_name, 'Unknown organiser') as organiser_name,
      coalesce(pr.full_name, '') as organiser_search,
      (select count(*) from public.saved_events s where s.event_id = e.id) as save_count,
      (select count(*) from public.event_reports r
        where r.event_id = e.id and r.status in ('open', 'reviewing')) as open_reports,
      exists (select 1 from public.featured_events f where f.event_id = e.id) as is_featured
    from public.events e
    left join public.profiles pr on pr.id = e.organiser_id
  ), filtered as (
    select * from base
    where (p_status is null or status = p_status)
      and (p_category is null or category = p_category)
      and (p_free is null or is_free = p_free)
      and (v_city is null or city ilike '%' || v_city || '%')
      and (v_search is null or title ilike '%' || v_search || '%' or organiser_search ilike '%' || v_search || '%')
      and (p_from is null or starts_at >= p_from::timestamptz)
      and (p_to is null or starts_at < (p_to + 1)::timestamptz)
  )
  select coalesce(jsonb_agg(row_to_json(t) order by t.starts_at desc), '[]'::jsonb),
         (select count(*) from filtered)
  into v_rows, v_total
  from (
    select * from filtered
    order by starts_at desc
    limit v_limit offset v_offset
  ) t;

  return jsonb_build_object('rows', v_rows, 'total', v_total, 'limit', v_limit, 'offset', v_offset);
end;
$$;

revoke all on function public.admin_list_events(public.event_status, text, public.event_category, text, boolean, date, date, integer, integer) from public, anon;
grant execute on function public.admin_list_events(public.event_status, text, public.event_category, text, boolean, date, date, integer, integer) to authenticated;

create or replace function public.admin_event_detail(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_event jsonb;
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'id', e.id,
    'title', e.title,
    'status', e.status,
    'category', e.category,
    'description', e.description,
    'venue', e.venue,
    'city', e.city,
    'startsAt', e.starts_at,
    'timezone', e.timezone,
    'isFree', e.is_free,
    'visibility', e.visibility,
    'createdAt', e.created_at,
    'publishedAt', e.published_at,
    'archivedAt', e.archived_at,
    'cancelledAt', e.cancelled_at,
    'heroImageUrl', e.hero_image_url,
    'tags', e.tags,
    'organiserId', e.organiser_id,
    'organiserName', coalesce(pr.full_name, 'Unknown organiser'),
    'organiserEmail', coalesce(u.email, ''),
    'isFeatured', exists (select 1 from public.featured_events f where f.event_id = e.id),
    'saveCount', (select count(*) from public.saved_events s where s.event_id = e.id),
    'notificationCount', (select count(*) from public.notifications n where n.event_id = e.id),
    'tiers', coalesce((
      select jsonb_agg(jsonb_build_object('name', t.name, 'price', t.price) order by t.position)
      from public.event_ticket_tiers t where t.event_id = e.id
    ), '[]'::jsonb),
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'reason', r.reason, 'details', r.details, 'status', r.status, 'createdAt', r.created_at
      ) order by r.created_at desc)
      from public.event_reports r where r.event_id = e.id
    ), '[]'::jsonb)
  )
  into v_event
  from public.events e
  left join public.profiles pr on pr.id = e.organiser_id
  left join auth.users u on u.id = e.organiser_id
  where e.id = p_event_id;

  return v_event;
end;
$$;

revoke all on function public.admin_event_detail(uuid) from public, anon;
grant execute on function public.admin_event_detail(uuid) to authenticated;

create or replace function public.restore_event(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status public.event_status;
  v_organiser uuid;
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;

  select status, organiser_id into v_status, v_organiser
  from public.events where id = p_event_id for update;
  if v_status is null then
    raise exception 'Event not found.';
  end if;
  if v_status = 'published' then
    return;
  end if;
  -- Restoring republishes, so the same age rule as publishing applies.
  if not public.is_verified_adult(v_organiser) then
    raise exception 'The organiser must verify their age before this event can be republished.' using errcode = '42501';
  end if;

  update public.events
  set status = 'published',
      archived_at = null,
      cancelled_at = null,
      published_at = coalesce(published_at, now())
  where id = p_event_id;

  perform public.log_admin_action('event.restore', 'event', p_event_id::text, jsonb_build_object('from', v_status), 'ok');
end;
$$;

revoke all on function public.restore_event(uuid) from public, anon;
grant execute on function public.restore_event(uuid) to authenticated;

-- 7. Aggregate metrics -------------------------------------------------------

create or replace function public.admin_overview(p_from timestamptz default (now() - interval '30 days'), p_to timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'generatedAt', now(),
    'range', jsonb_build_object('from', p_from, 'to', p_to),
    'users', jsonb_build_object(
      'total', (select count(*) from public.profiles),
      'today', (select count(*) from public.profiles where created_at >= date_trunc('day', now())),
      'week', (select count(*) from public.profiles where created_at >= now() - interval '7 days'),
      'month', (select count(*) from public.profiles where created_at >= now() - interval '30 days'),
      'inRange', (select count(*) from public.profiles where created_at >= p_from and created_at < p_to),
      'admins', (select count(*) from public.profiles where role = 'admin'),
      'suspended', (select count(*) from public.profiles where suspended_at is not null),
      'unverified', (select count(*) from public.profiles where date_of_birth is null)
    ),
    'events', jsonb_build_object(
      'total', (select count(*) from public.events),
      'published', (select count(*) from public.events where status = 'published'),
      'archived', (select count(*) from public.events where status = 'archived'),
      'cancelled', (select count(*) from public.events where status = 'cancelled'),
      'removed', (select count(*) from public.events where status = 'removed'),
      'featured', (select count(*) from public.featured_events),
      'inRange', (select count(*) from public.events where created_at >= p_from and created_at < p_to),
      'free', (select count(*) from public.events where is_free),
      'paid', (select count(*) from public.events where not is_free)
    ),
    'saves', jsonb_build_object(
      'total', (select count(*) from public.saved_events),
      'inRange', (select count(*) from public.saved_events where created_at >= p_from and created_at < p_to)
    ),
    'reports', jsonb_build_object(
      'total', (select count(*) from public.event_reports),
      'open', (select count(*) from public.event_reports where status = 'open'),
      'reviewing', (select count(*) from public.event_reports where status = 'reviewing'),
      'resolved', (select count(*) from public.event_reports where status = 'resolved'),
      'dismissed', (select count(*) from public.event_reports where status = 'dismissed'),
      'inRange', (select count(*) from public.event_reports where created_at >= p_from and created_at < p_to)
    ),
    'notifications', jsonb_build_object(
      'total', (select count(*) from public.notifications),
      'unread', (select count(*) from public.notifications where read_at is null),
      'pushSent', (select count(*) from public.notifications where push_sent_at is not null),
      'pushPending', (select count(*) from public.notifications where push_sent_at is null and push_attempts < 5),
      'pushFailed', (select count(*) from public.notifications where push_sent_at is null and push_attempts >= 5),
      'subscriptions', (select count(*) from public.push_subscriptions)
    ),
    'visits', jsonb_build_object(
      'views', (select count(*) from public.page_views where day between p_from::date and p_to::date),
      'visitors', (select count(distinct visitor_hash) from public.page_views where day between p_from::date and p_to::date)
    ),
    'activity', jsonb_build_object(
      'dau', (
        select count(distinct user_id) from (
          select user_id from public.saved_events where created_at >= now() - interval '1 day'
          union select organiser_id as user_id from public.events where created_at >= now() - interval '1 day'
          union select user_id from public.notifications where read_at >= now() - interval '1 day'
        ) a
      ),
      'wau', (
        select count(distinct user_id) from (
          select user_id from public.saved_events where created_at >= now() - interval '7 days'
          union select organiser_id as user_id from public.events where created_at >= now() - interval '7 days'
          union select user_id from public.notifications where read_at >= now() - interval '7 days'
        ) a
      ),
      'mau', (
        select count(distinct user_id) from (
          select user_id from public.saved_events where created_at >= now() - interval '30 days'
          union select organiser_id as user_id from public.events where created_at >= now() - interval '30 days'
          union select user_id from public.notifications where read_at >= now() - interval '30 days'
        ) a
      )
    )
  );
end;
$$;

revoke all on function public.admin_overview(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_overview(timestamptz, timestamptz) to authenticated;

create or replace function public.admin_series(p_from date, p_to date)
returns table (day date, users integer, events integer, saves integer, reports integer, views integer, visitors integer)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;

  return query
  select
    d::date,
    (select count(*)::integer from public.profiles p where p.created_at >= d and p.created_at < d + interval '1 day'),
    (select count(*)::integer from public.events e where e.created_at >= d and e.created_at < d + interval '1 day'),
    (select count(*)::integer from public.saved_events s where s.created_at >= d and s.created_at < d + interval '1 day'),
    (select count(*)::integer from public.event_reports r where r.created_at >= d and r.created_at < d + interval '1 day'),
    (select count(*)::integer from public.page_views v where v.day = d::date),
    (select count(distinct v.visitor_hash)::integer from public.page_views v where v.day = d::date)
  from generate_series(p_from::timestamptz, least(p_to, current_date)::timestamptz, interval '1 day') as d;
end;
$$;

revoke all on function public.admin_series(date, date) from public, anon;
grant execute on function public.admin_series(date, date) to authenticated;

create or replace function public.admin_breakdowns()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('category', category, 'count', total) order by total desc)
      from (
        select category, count(*) as total from public.events group by category
      ) c
    ), '[]'::jsonb),
    'cities', coalesce((
      select jsonb_agg(jsonb_build_object('city', city, 'count', total) order by total desc)
      from (
        select coalesce(nullif(trim(city), ''), 'Unspecified') as city, count(*) as total
        from public.events group by 1
        order by 2 desc limit 10
      ) c
    ), '[]'::jsonb),
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object('role', role, 'count', total) order by role)
      from (select role, count(*) as total from public.profiles group by role) r
    ), '[]'::jsonb),
    'pricing', jsonb_build_object(
      'free', (select count(*) from public.events where is_free),
      'paid', (select count(*) from public.events where not is_free)
    )
  );
end;
$$;

revoke all on function public.admin_breakdowns() from public, anon;
grant execute on function public.admin_breakdowns() to authenticated;

-- 8. Privacy-conscious page views -------------------------------------------
-- One row per visitor hash, path and day. No IP address, user id, user agent or
-- full referrer is stored; the hash is produced by the server from the request
-- and a rotating daily salt.

create table if not exists public.page_views (
  id bigserial primary key,
  day date not null default current_date,
  path text not null check (char_length(path) between 1 and 200),
  device text not null default 'unknown' check (device in ('mobile', 'tablet', 'desktop', 'unknown')),
  referrer_host text,
  visitor_hash text not null check (char_length(visitor_hash) between 16 and 64),
  created_at timestamptz not null default now(),
  unique (visitor_hash, path, day)
);

alter table public.page_views drop constraint if exists page_views_referrer_host_length;
alter table public.page_views add constraint page_views_referrer_host_length
  check (referrer_host is null or char_length(referrer_host) <= 120);

create index if not exists page_views_day_idx on public.page_views (day);
create index if not exists page_views_path_idx on public.page_views (path, day);

alter table public.page_views enable row level security;

drop policy if exists "Admins can read page views" on public.page_views;
create policy "Admins can read page views"
  on public.page_views for select
  to authenticated
  using (public.is_admin());

revoke all on public.page_views from anon, authenticated;
grant select on public.page_views to authenticated;

create or replace function public.record_page_view(
  p_path text,
  p_device text,
  p_referrer_host text,
  p_visitor_hash text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_path is null or char_length(trim(p_path)) not between 1 and 200 then
    return;
  end if;
  if p_visitor_hash is null or char_length(p_visitor_hash) < 16 then
    return;
  end if;

  -- Anyone can reach this function with the public anon key, so two caps bound
  -- what one client and one day can write. Duplicates of the same (visitor,
  -- path, day) are already dropped by the unique constraint, so the caps only
  -- count distinct rows. 5,000 rows a day with a 120-day retention keeps the
  -- table under ~600k rows; raise both numbers together if real traffic needs it.
  if (select count(*) from public.page_views
       where visitor_hash = p_visitor_hash and day = current_date) >= 300 then
    return;
  end if;
  if (select count(*) from public.page_views where day = current_date) >= 5000 then
    return;
  end if;

  insert into public.page_views (day, path, device, referrer_host, visitor_hash)
  values (
    current_date,
    left(trim(p_path), 200),
    case when p_device in ('mobile', 'tablet', 'desktop') then p_device else 'unknown' end,
    nullif(left(coalesce(p_referrer_host, ''), 120), ''),
    left(p_visitor_hash, 64)
  )
  on conflict (visitor_hash, path, day) do nothing;
end;
$$;

revoke all on function public.record_page_view(text, text, text, text) from public;
grant execute on function public.record_page_view(text, text, text, text) to anon, authenticated;

create or replace function public.admin_analytics(p_from date default current_date - 30, p_to date default current_date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'views', (select count(*) from public.page_views where day between p_from and p_to),
    'visitors', (select count(distinct visitor_hash) from public.page_views where day between p_from and p_to),
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object('path', path, 'views', views, 'visitors', visitors) order by views desc)
      from (
        select path, count(*) as views, count(distinct visitor_hash) as visitors
        from public.page_views where day between p_from and p_to
        group by path order by 2 desc limit 12
      ) p
    ), '[]'::jsonb),
    'devices', coalesce((
      select jsonb_agg(jsonb_build_object('device', device, 'views', views) order by views desc)
      from (
        select device, count(*) as views from public.page_views where day between p_from and p_to group by device
      ) d
    ), '[]'::jsonb),
    'referrers', coalesce((
      select jsonb_agg(jsonb_build_object('host', host, 'views', views) order by views desc)
      from (
        select coalesce(referrer_host, 'Direct') as host, count(*) as views
        from public.page_views where day between p_from and p_to
        group by 1 order by 2 desc limit 10
      ) r
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.admin_analytics(date, date) from public, anon;
grant execute on function public.admin_analytics(date, date) to authenticated;

-- The delete itself has no role check: the scheduled job runs without a JWT.
-- It is not granted to any API role, so only the two callers below reach it.
create or replace function public.prune_page_views_internal(p_keep_days integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer;
begin
  delete from public.page_views
  where day < current_date - greatest(coalesce(p_keep_days, 120), 7);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.prune_page_views_internal(integer) from public, anon, authenticated;

create or replace function public.prune_page_views(p_keep_days integer default 120)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer;
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;

  v_deleted := public.prune_page_views_internal(p_keep_days);
  perform public.log_admin_action('analytics.prune', 'page_views', null, jsonb_build_object('deleted', v_deleted), 'ok');
  return v_deleted;
end;
$$;

revoke all on function public.prune_page_views(integer) from public, anon;
grant execute on function public.prune_page_views(integer) to authenticated;

-- Retention is only a bound if something runs it. Supabase projects usually
-- have pg_cron enabled for the notification dispatcher; schedule the prune
-- there so the collector cannot grow the table unattended.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and to_regclass('cron.job') is not null then
    begin
      perform cron.unschedule(jobid)
      from cron.job
      where jobname = 'oblee-prune-page-views';
    exception when others then
      null;
    end;

    begin
      perform cron.schedule(
        'oblee-prune-page-views',
        '17 3 * * *',
        'select public.prune_page_views_internal(120);'
      );
      raise notice 'Scheduled oblee-prune-page-views daily at 03:17 UTC.';
    exception when others then
      raise notice 'pg_cron scheduling skipped: %', sqlerrm;
    end;
  else
    raise notice 'pg_cron is not enabled; schedule select public.prune_page_views_internal(120) externally.';
  end if;
end $$;

-- 9. Database and storage reporting -----------------------------------------

create or replace function public.admin_storage_report()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tables jsonb;
  v_storage jsonb;
  v_storage_error text;
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('table', relname, 'bytes', bytes) order by bytes desc), '[]'::jsonb)
  into v_tables
  from (
    select c.relname, pg_total_relation_size(c.oid) as bytes
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
    order by bytes desc
    limit 12
  ) t;

  begin
    select jsonb_build_object(
      'objects', count(*),
      'bytes', coalesce(sum((o.metadata ->> 'size')::bigint), 0)
    )
    into v_storage
    from storage.objects o;
  exception when others then
    v_storage := null;
    v_storage_error := 'Storage metadata is not readable by this project role.';
  end;

  return jsonb_build_object(
    'checkedAt', now(),
    'database', jsonb_build_object(
      'sizeBytes', pg_database_size(current_database()),
      'tables', v_tables
    ),
    'storage', v_storage,
    'storageError', v_storage_error
  );
end;
$$;

revoke all on function public.admin_storage_report() from public, anon;
grant execute on function public.admin_storage_report() to authenticated;

-- 10. Notification administration -------------------------------------------

do $$ begin
  alter type public.notification_kind add value if not exists 'announcement';
exception when others then null; end $$;

create or replace function public.admin_notification_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'checkedAt', now(),
    'byKind', coalesce((
      select jsonb_agg(jsonb_build_object('kind', kind, 'count', total) order by total desc)
      from (select kind, count(*) as total from public.notifications group by kind) k
    ), '[]'::jsonb),
    'totals', jsonb_build_object(
      'total', (select count(*) from public.notifications),
      'unread', (select count(*) from public.notifications where read_at is null),
      'pushSent', (select count(*) from public.notifications where push_sent_at is not null),
      'pushPending', (select count(*) from public.notifications where push_sent_at is null and push_attempts < 5),
      'pushFailed', (select count(*) from public.notifications where push_sent_at is null and push_attempts >= 5),
      'subscriptions', (select count(*) from public.push_subscriptions),
      'subscriptionsWithError', (select count(*) from public.push_subscriptions where last_error is not null)
    ),
    'reminders', jsonb_build_object(
      'pending', (select count(*) from public.event_reminders where sent_at is null),
      'sent', (select count(*) from public.event_reminders where sent_at is not null),
      'overdue', (select count(*) from public.event_reminders where sent_at is null and due_at < now() - interval '1 hour')
    ),
    'lastDeliveryAt', (select max(push_sent_at) from public.notifications),
    'lastCreatedAt', (select max(created_at) from public.notifications)
  );
end;
$$;

revoke all on function public.admin_notification_stats() from public, anon;
grant execute on function public.admin_notification_stats() to authenticated;

create or replace function public.admin_failed_notifications(p_limit integer default 25)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', id,
      'kind', kind,
      'attempts', push_attempts,
      'error', push_error,
      'createdAt', created_at,
      'userId', user_id
    ) order by created_at desc)
    from (
      select * from public.notifications
      where push_sent_at is null and push_attempts >= 5
      order by created_at desc
      limit v_limit
    ) f
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_failed_notifications(integer) from public, anon;
grant execute on function public.admin_failed_notifications(integer) to authenticated;

create or replace function public.admin_broadcast_notification(p_title text, p_body text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text := nullif(trim(coalesce(p_title, '')), '');
  v_body text := nullif(trim(coalesce(p_body, '')), '');
  v_key text;
  v_count integer;
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;
  if v_title is null or char_length(v_title) > 120 then
    raise exception 'Announcements need a title of 120 characters or fewer.';
  end if;
  if v_body is null or char_length(v_body) > 600 then
    raise exception 'Announcements need a body of 600 characters or fewer.';
  end if;

  v_key := 'announce:' || md5(v_title || '|' || v_body);

  insert into public.notifications (user_id, kind, title, body, dedupe_key)
  select p.id, 'announcement'::public.notification_kind, v_title, v_body, v_key
  from public.profiles p
  where p.suspended_at is null
  on conflict (user_id, dedupe_key) do nothing;

  get diagnostics v_count = row_count;
  perform public.log_admin_action(
    'notification.broadcast',
    'notification',
    null,
    jsonb_build_object('title', v_title, 'recipients', v_count),
    'ok'
  );
  return v_count;
end;
$$;

revoke all on function public.admin_broadcast_notification(text, text) from public, anon;
grant execute on function public.admin_broadcast_notification(text, text) to authenticated;

-- 11. Audit reading ----------------------------------------------------------

create or replace function public.admin_list_audit(
  p_limit integer default 50,
  p_offset integer default 0,
  p_action text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_action text := nullif(trim(coalesce(p_action, '')), '');
  v_rows jsonb;
  v_total integer;
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;

  with filtered as (
    select * from public.admin_audit_log
    where v_action is null or action = v_action
  )
  select coalesce(jsonb_agg(row_to_json(t) order by t.created_at desc), '[]'::jsonb),
         (select count(*) from filtered)
  into v_rows, v_total
  from (
    select * from filtered order by created_at desc limit v_limit offset v_offset
  ) t;

  return jsonb_build_object('rows', v_rows, 'total', v_total);
end;
$$;

revoke all on function public.admin_list_audit(integer, integer, text) from public, anon;
grant execute on function public.admin_list_audit(integer, integer, text) to authenticated;

-- 12. Audit the existing moderation paths ------------------------------------

create or replace function public.remove_event(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;

  update public.events
  set status = 'removed', archived_at = null
  where id = p_event_id;

  delete from public.featured_events where event_id = p_event_id;

  perform public.log_admin_action('event.remove', 'event', p_event_id::text, '{}'::jsonb, 'ok');
end;
$$;

create or replace function public.set_event_featured(p_event_id uuid, p_featured boolean, p_rank integer default 0)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status public.event_status;
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;

  select status into v_status from public.events where id = p_event_id;
  if v_status is null then
    raise exception 'Event not found.';
  end if;

  if p_featured then
    if v_status <> 'published' then
      raise exception 'Only published events can be featured.';
    end if;
    insert into public.featured_events (event_id, rank, created_by)
    values (p_event_id, coalesce(p_rank, 0), auth.uid())
    on conflict (event_id) do update set rank = excluded.rank;
  else
    delete from public.featured_events where event_id = p_event_id;
  end if;

  perform public.log_admin_action(
    case when p_featured then 'event.feature' else 'event.unfeature' end,
    'event',
    p_event_id::text,
    jsonb_build_object('rank', coalesce(p_rank, 0)),
    'ok'
  );
end;
$$;

create or replace function public.resolve_event_report(p_report_id uuid, p_status public.report_status)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only.' using errcode = '42501';
  end if;
  if p_status not in ('reviewing', 'resolved', 'dismissed') then
    raise exception 'Unknown report status.';
  end if;

  update public.event_reports
  set status = p_status,
      resolved_at = case when p_status in ('resolved', 'dismissed') then now() else null end,
      resolved_by = auth.uid()
  where id = p_report_id;

  if not found then
    raise exception 'Report not found.';
  end if;

  perform public.log_admin_action('report.status', 'report', p_report_id::text, jsonb_build_object('status', p_status), 'ok');
end;
$$;

-- 13. Indexes justified by the dashboard queries -----------------------------

create index if not exists events_created_at_idx on public.events (created_at desc);
create index if not exists events_published_at_idx on public.events (published_at desc);
create index if not exists saved_events_created_idx on public.saved_events (created_at desc);
create index if not exists event_reports_created_idx on public.event_reports (created_at desc);

create extension if not exists pg_trgm;
create index if not exists events_title_trgm_idx on public.events using gin (title gin_trgm_ops);
