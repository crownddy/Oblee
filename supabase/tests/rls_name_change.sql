-- Row Level Security tests: the 30-day name change limit.
-- Run with scripts/test-rls.sh. Every call runs as the role a real client would
-- use, so these assertions cover the policies and grants PostgREST relies on,
-- not just the SQL functions.

\set ON_ERROR_STOP on

-- Fixtures ------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('a1a1a1a1-1111-4111-8111-111111111111', 'name-a@oblee.test',
   '{"full_name":"Ada Name","role":"attendee","date_of_birth":"1994-01-01"}'),
  ('a2a2a2a2-2222-4222-8222-222222222222', 'name-b@oblee.test',
   '{"full_name":"Bola Name","role":"attendee","date_of_birth":"1992-02-02"}'),
  ('a3a3a3a3-3333-4333-8333-333333333333', 'name-admin@oblee.test',
   '{"full_name":"Dami Name Admin","role":"attendee","date_of_birth":"1990-03-03"}');

alter table public.profiles disable trigger profiles_guard_role;
update public.profiles set role = 'admin' where id = 'a3a3a3a3-3333-4333-8333-333333333333';
alter table public.profiles enable trigger profiles_guard_role;

-- A helper that fails loudly when a statement unexpectedly succeeds.
create or replace function tests.refused(p_sql text, p_label text, p_expect text default null)
returns void
language plpgsql
as $$
begin
  execute p_sql;
  raise exception 'FAIL: % was accepted', p_label;
exception
  when others then
    if sqlerrm like 'FAIL:%' then
      raise;
    end if;
    if p_expect is not null and position(p_expect in sqlerrm) = 0 then
      raise exception 'FAIL: % refused with the wrong error (%)', p_label, sqlerrm;
    end if;
    raise notice 'ok: % (%)', p_label, sqlerrm;
end;
$$;
grant execute on function tests.refused(text, text, text) to public;

-- Signed-in member ----------------------------------------------------------
set role authenticated;
select set_config('request.jwt.claim.sub', 'a1a1a1a1-1111-4111-8111-111111111111', false);

select tests.expect(
  (select (public.my_name_status() ->> 'can_change')::boolean::int),
  1, 'a new account can change its name');

select tests.expect(
  (select (public.my_name_status() ->> 'next_change_at') is null)::int,
  1, 'a new account has no next change date');

select tests.expect(
  (select (public.update_my_name('Ada New Name') ->> 'status') = 'updated')::int,
  1, 'the first name change is applied');

select tests.expect(
  (select count(*) from public.profiles where id = 'a1a1a1a1-1111-4111-8111-111111111111' and full_name = 'Ada New Name'),
  1, 'the new name is stored');

select tests.expect(
  (select (public.my_name_status() ->> 'can_change')::boolean::int),
  0, 'the account cannot change its name again immediately');

select tests.expect(
  (select (public.update_my_name('Ada Second Try') ->> 'status') = 'blocked')::int,
  1, 'a second change before 30 days is refused');

select tests.expect(
  (select count(*) from public.profiles where id = 'a1a1a1a1-1111-4111-8111-111111111111' and full_name = 'Ada New Name'),
  1, 'a refused change leaves the stored name alone');

select tests.expect(
  (select (public.update_my_name('Ada New Name') ->> 'status') = 'unchanged')::int,
  1, 'saving the same name is reported as unchanged');

select tests.expect(
  (select (public.update_my_name('Ada Second Try') ->> 'status') = 'blocked')::int,
  1, 'an unchanged save does not consume the allowance');

-- A fresh session (signing out and back in) reads the same stored timestamp.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', 'a1a1a1a1-1111-4111-8111-111111111111', false);

select tests.expect(
  (select (public.my_name_status() ->> 'can_change')::boolean::int),
  0, 'the restriction survives a new session');

-- The timestamp itself is not exposed to the client.
select tests.refused(
  $$select full_name_changed_at from public.profiles where id = 'a1a1a1a1-1111-4111-8111-111111111111'$$,
  'reading the change timestamp directly', 'permission denied');

-- Direct writes are refused --------------------------------------------------
select tests.refused(
  $$update public.profiles set full_name = 'Bypass Attempt' where id = 'a1a1a1a1-1111-4111-8111-111111111111'$$,
  'updating the name column directly', 'permission denied');

select tests.refused(
  $$update public.profiles set full_name_changed_at = null where id = 'a1a1a1a1-1111-4111-8111-111111111111'$$,
  'clearing the change timestamp directly', 'permission denied');

select tests.refused(
  $$update public.profiles set full_name = 'Bypass Attempt', full_name_changed_at = null where id = 'a1a1a1a1-1111-4111-8111-111111111111'$$,
  'renaming and resetting the timestamp in one request', 'permission denied');

select tests.refused(
  $$update public.profiles set full_name = 'Someone Else' where id = 'a2a2a2a2-2222-4222-8222-222222222222'$$,
  'updating another member''s name', 'permission denied');

-- Existing profile writes keep working: only the name columns are withdrawn.
with changed as (
  update public.profiles set avatar_url = 'https://example.test/avatar.png'
  where id = 'a1a1a1a1-1111-4111-8111-111111111111'
  returning 1
)
select tests.expect((select count(*) from changed), 1, 'the avatar column is still writable by its owner');

-- Invalid names --------------------------------------------------------------
select tests.refused(
  $$select public.update_my_name('')$$,
  'an empty name', 'Enter your full name');

select tests.refused(
  $$select public.update_my_name('A')$$,
  'a one-character name', 'Enter your full name');

select tests.refused(
  $$select public.update_my_name(repeat('a', 81))$$,
  'a name over 80 characters', 'too long');

select tests.refused(
  $$select public.update_my_name('   ')$$,
  'a blank name', 'Enter your full name');

-- Exactly 30 days ------------------------------------------------------------
reset role;
alter table public.profiles disable trigger profiles_guard_name;
update public.profiles
   set full_name_changed_at = now() - interval '29 days 23 hours'
 where id = 'a1a1a1a1-1111-4111-8111-111111111111';
alter table public.profiles enable trigger profiles_guard_name;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1a1a1a1-1111-4111-8111-111111111111', false);

select tests.expect(
  (select (public.update_my_name('Ada Almost') ->> 'status') = 'blocked')::int,
  1, 'one hour short of 30 days the change is refused');

reset role;
alter table public.profiles disable trigger profiles_guard_name;
update public.profiles
   set full_name_changed_at = now() - interval '30 days'
 where id = 'a1a1a1a1-1111-4111-8111-111111111111';
alter table public.profiles enable trigger profiles_guard_name;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1a1a1a1-1111-4111-8111-111111111111', false);

select tests.expect(
  (select (public.update_my_name('Ada Thirty') ->> 'status') = 'updated')::int,
  1, 'exactly 30 days later the change is allowed');

select tests.expect(
  (select count(*) from public.profiles where id = 'a1a1a1a1-1111-4111-8111-111111111111' and full_name = 'Ada Thirty'),
  1, 'the change after 30 days is stored');

-- Whitespace is normalised, so a stray space is not a "different" name.
reset role;
alter table public.profiles disable trigger profiles_guard_name;
update public.profiles
   set full_name_changed_at = now() - interval '31 days'
 where id = 'a1a1a1a1-1111-4111-8111-111111111111';
alter table public.profiles enable trigger profiles_guard_name;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1a1a1a1-1111-4111-8111-111111111111', false);

select tests.expect(
  (select (public.update_my_name('  Ada   Thirty  ') ->> 'status') = 'unchanged')::int,
  1, 'extra whitespace does not count as a change');

select tests.expect(
  (select (public.update_my_name('Ada  Four  Spaces') ->> 'status') = 'updated')::int,
  1, 'a real change with messy spacing is applied');

select tests.expect(
  (select count(*) from public.profiles where id = 'a1a1a1a1-1111-4111-8111-111111111111' and full_name = 'Ada Four Spaces'),
  1, 'the stored name is collapsed to single spaces');

-- Every screen reads the name from profiles, so a rename reaches event cards
-- without touching the event rows.
reset role;
alter table public.events disable trigger events_require_verified_adult;
insert into public.events (id, organiser_id, title, category, venue, city, starts_at, visibility, status)
values ('a1a1a1a1-0000-4000-8000-000000000001', 'a1a1a1a1-1111-4111-8111-111111111111',
        'Name Join Check', 'party', 'Lekki', 'Lagos', now() + interval '5 days', 'public', 'published');
alter table public.events enable trigger events_require_verified_adult;

select tests.expect(
  (select count(*) from public.events e join public.profiles p on p.id = e.organiser_id
    where e.id = 'a1a1a1a1-0000-4000-8000-000000000001' and p.full_name = 'Ada Four Spaces'),
  1, 'event organiser names follow the renamed profile');

select tests.expect(
  (select count(*) from public.profiles p join auth.users u on u.id = p.id
    where p.id = 'a1a1a1a1-1111-4111-8111-111111111111'
      and u.email = 'name-a@oblee.test'
      and p.role = 'attendee'),
  1, 'the rename keeps the account id, email and role');

set role authenticated;
select set_config('request.jwt.claim.sub', 'a1a1a1a1-1111-4111-8111-111111111111', false);

-- One account cannot spend another account's allowance.
select set_config('request.jwt.claim.sub', 'a2a2a2a2-2222-4222-8222-222222222222', false);

select tests.expect(
  (select (public.update_my_name('Bola Renamed') ->> 'status') = 'updated')::int,
  1, 'a second account has its own first change');

select tests.expect(
  (select count(*) from public.profiles where id = 'a1a1a1a1-1111-4111-8111-111111111111' and full_name = 'Ada Four Spaces'),
  1, 'the first account keeps its name');

select tests.expect(
  (select (public.my_name_status() ->> 'can_change')::boolean::int),
  0, 'the second account is now restricted too');

-- The guard trigger holds even if the column grant is ever handed back.
reset role;
grant update (full_name) on public.profiles to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub', 'a1a1a1a1-1111-4111-8111-111111111111', false);

select tests.refused(
  $$update public.profiles set full_name = 'Trigger Bypass' where id = 'a1a1a1a1-1111-4111-8111-111111111111'$$,
  'a direct name write even with the column grant', 'Change your name from your profile');

reset role;
revoke update (full_name) on public.profiles from authenticated;

-- Administrators cannot rename people behind their back either.
set role authenticated;
select set_config('request.jwt.claim.sub', 'a3a3a3a3-3333-4333-8333-333333333333', false);

select tests.refused(
  $$update public.profiles set full_name = 'Admin Rename' where id = 'a2a2a2a2-2222-4222-8222-222222222222'$$,
  'an administrator renaming another member', 'permission denied');

-- Anonymous visitors ---------------------------------------------------------
set role anon;
select set_config('request.jwt.claim.sub', '', false);

select tests.refused(
  $$select public.update_my_name('Anon Name')$$,
  'an anonymous name change', 'permission denied');

select tests.refused(
  $$select public.my_name_status()$$,
  'an anonymous status read', 'permission denied');

reset role;

-- Fixtures out: the suites share one database, and a published event left
-- behind breaks the discovery counts in rls_private_events.
delete from public.events where id = 'a1a1a1a1-0000-4000-8000-000000000001';
