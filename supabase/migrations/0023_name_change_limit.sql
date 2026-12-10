-- Oblee 0023: one name change every 30 days.
--
-- The rule has to hold for a crafted PostgREST request, not just for the form, so
-- `full_name` stops being a column the client may write: the grant from 0002 is
-- reduced to `avatar_url`, and update_my_name() (SECURITY DEFINER) becomes the
-- only writer. The guard trigger covers every remaining path - an administrator
-- update, the service role, a future grant - so a name cannot move without the
-- 30-day check.
--
-- Time is the database clock (now()), never a value sent by the browser, and the
-- row is locked FOR UPDATE so two devices changing the name at the same moment
-- are serialised: the second one sees the timestamp the first one wrote.

alter table public.profiles
  add column if not exists full_name_changed_at timestamptz;

comment on column public.profiles.full_name_changed_at is
  'Server time of the last successful name change. Null until the member changes their name.';

revoke update (full_name, avatar_url) on public.profiles from authenticated;
grant update (avatar_url) on public.profiles to authenticated;

create or replace function public.guard_profile_name()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.full_name is distinct from old.full_name
     or new.full_name_changed_at is distinct from old.full_name_changed_at then
    -- Only update_my_name() sets this flag, inside its own transaction.
    if coalesce(current_setting('oblee.name_change', true), '') <> 'allowed' then
      raise exception 'Change your name from your profile.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_name on public.profiles;
create trigger profiles_guard_name
  before update on public.profiles
  for each row execute function public.guard_profile_name();

create or replace function public.my_name_status()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'full_name', p.full_name,
    'last_changed_at', p.full_name_changed_at,
    'next_change_at',
      case
        when p.full_name_changed_at is null then null
        else p.full_name_changed_at + interval '30 days'
      end,
    'can_change',
      p.full_name_changed_at is null
      or p.full_name_changed_at <= now() - interval '30 days'
  )
  from public.profiles p
  where p.id = auth.uid();
$$;

create or replace function public.update_my_name(p_full_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_current text;
  v_changed_at timestamptz;
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Sign in to change your name.' using errcode = '42501';
  end if;

  v_name := regexp_replace(btrim(coalesce(p_full_name, '')), '\s+', ' ', 'g');

  if char_length(v_name) < 2 then
    raise exception 'Enter your full name.' using errcode = '22023';
  end if;
  if char_length(v_name) > 80 then
    raise exception 'That name is too long.' using errcode = '22023';
  end if;

  select full_name, full_name_changed_at
    into v_current, v_changed_at
    from public.profiles
   where id = v_uid
     for update;

  if not found then
    raise exception 'Your profile could not be found.' using errcode = 'P0002';
  end if;

  -- Saving the name already on record is not a change, so it costs no allowance.
  if v_current is not distinct from v_name then
    return jsonb_build_object(
      'status', 'unchanged',
      'full_name', v_current,
      'last_changed_at', v_changed_at,
      'next_change_at',
        case
          when v_changed_at is null then null
          else v_changed_at + interval '30 days'
        end
    );
  end if;

  if v_changed_at is not null and v_changed_at > v_now - interval '30 days' then
    return jsonb_build_object(
      'status', 'blocked',
      'full_name', v_current,
      'last_changed_at', v_changed_at,
      'next_change_at', v_changed_at + interval '30 days'
    );
  end if;

  perform set_config('oblee.name_change', 'allowed', true);

  update public.profiles
     set full_name = v_name,
         full_name_changed_at = v_now
   where id = v_uid;

  perform set_config('oblee.name_change', '', true);

  return jsonb_build_object(
    'status', 'updated',
    'full_name', v_name,
    'last_changed_at', v_now,
    'next_change_at', v_now + interval '30 days'
  );
end;
$$;

revoke all on function public.my_name_status() from public, anon;
revoke all on function public.update_my_name(text) from public, anon;

grant execute on function public.my_name_status() to authenticated;
grant execute on function public.update_my_name(text) to authenticated;
