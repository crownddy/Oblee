-- Row Level Security tests: the super administrator dashboard.
-- Run with scripts/test-rls.sh. Every call runs as the role a real client would
-- use, so these assertions cover the policies and grants PostgREST relies on,
-- not just the SQL functions.

\set ON_ERROR_STOP on

-- The harness has no metadata column on storage.objects; the real project does.
alter table storage.objects add column if not exists metadata jsonb;

-- Fixtures ------------------------------------------------------------------
-- The master address is confirmed. A second administrator, two attendees and a
-- suspended attendee cover the ordinary paths.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('b0000000-0000-4000-8000-000000000001', 'cloudcrownddy@gmail.com', now(),
   '{"full_name":"Oblee Owner","date_of_birth":"1990-01-01"}'),
  ('b0000000-0000-4000-8000-000000000002', 'admin-two@oblee.test', now(),
   '{"full_name":"Admin Two","role":"attendee","date_of_birth":"1991-02-02"}'),
  ('b0000000-0000-4000-8000-000000000003', 'attendee-one@oblee.test', now(),
   '{"full_name":"Ada Attendee","role":"attendee","date_of_birth":"1994-03-03"}'),
  ('b0000000-0000-4000-8000-000000000004', 'attendee-two@oblee.test', now(),
   '{"full_name":"Bola Attendee","role":"organiser","date_of_birth":"1993-04-04"}');

-- The master address is promoted by the sign-up trigger itself.
select tests.expect(
  (select count(*) from public.profiles where id = 'b0000000-0000-4000-8000-000000000001' and role = 'admin'),
  1, 'the master address is created as an administrator');

alter table public.profiles disable trigger profiles_guard_role;
update public.profiles set role = 'admin' where id = 'b0000000-0000-4000-8000-000000000002';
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

-- Events, saves, reports and notifications for the metric assertions ---------
insert into public.events (id, organiser_id, title, category, venue, city, starts_at, status, is_free) values
  ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000004',
   'Lagos Beach Party', 'party', 'Landmark', 'Lagos', now() + interval '10 days', 'published', true),
  ('c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000004',
   'Abuja Concert', 'concert', 'Transcorp', 'Abuja', now() + interval '20 days', 'published', false);

insert into public.events (id, organiser_id, title, category, venue, city, starts_at, status, archived_at, is_free) values
  ('c0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000004',
   'Archived Owambe', 'owambe', 'Hall', 'Lagos', now() - interval '5 days', 'archived', now(), true);

insert into public.events (id, organiser_id, title, category, venue, city, starts_at, status, cancelled_at, is_free) values
  ('c0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000004',
   'Cancelled Festival', 'festival', 'Field', 'Ibadan', now() + interval '30 days', 'cancelled', now(), true);

insert into public.saved_events (user_id, event_id) values
  ('b0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001');

insert into public.event_reports (id, event_id, reporter_id, reason, details) values
  ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002',
   'b0000000-0000-4000-8000-000000000003', 'Misleading price', 'The flyer says free.');

insert into storage.buckets (id, name, public) values ('event-covers', 'event-covers', false)
  on conflict (id) do nothing;
insert into storage.objects (bucket_id, name, metadata) values
  ('event-covers', 'b0000000-0000-4000-8000-000000000004/cover.jpg', '{"size": 2048}');

-- Master administrator identity ---------------------------------------------
set role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000001', false);

select tests.expect(case when public.is_master_admin() then 1 else 0 end, 1, 'the master session is recognised');
select tests.expect(case when public.is_admin() then 1 else 0 end, 1, 'the master session is an administrator');
select tests.expect(
  (public.admin_overview() #>> '{users,total}')::bigint, 4, 'the master can read the overview');
select tests.expect(
  (select max(total_count) from public.admin_list_users()), 4, 'the master can read the user directory');
select tests.expect(
  (public.admin_list_events() #>> '{total}')::bigint, 4, 'the master can read the event directory');
select tests.expect(
  case when (public.admin_storage_report() #>> '{database,sizeBytes}')::bigint > 0 then 1 else 0 end,
  1, 'the master can read database size');
select tests.expect(
  (public.admin_storage_report() #>> '{storage,bytes}')::bigint, 2048, 'storage bytes come from object metadata');
select tests.expect(
  (public.admin_notification_stats() #>> '{totals,total}')::bigint, 0, 'the master can read notification totals');
select tests.expect(
  (public.admin_list_audit() #>> '{total}')::bigint, 0, 'the audit log starts empty');
select tests.expect(
  (public.admin_analytics() #>> '{views}')::bigint, 0, 'the master can read visitor analytics');

-- The master cannot lose access ---------------------------------------------
reset role;
select tests.refused(
  $$update public.profiles set role = 'attendee' where id = 'b0000000-0000-4000-8000-000000000001'$$,
  'a direct write cannot demote the master',
  'master administrator role cannot be changed');
select tests.refused(
  $$update public.profiles set suspended_at = now() where id = 'b0000000-0000-4000-8000-000000000001'$$,
  'a direct write cannot suspend the master',
  'master administrator cannot be suspended');
select tests.refused(
  $$delete from public.profiles where id = 'b0000000-0000-4000-8000-000000000001'$$,
  'a direct write cannot delete the master',
  'master administrator account cannot be deleted');

set role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000002', false);
select tests.refused(
  $$select public.set_user_role('b0000000-0000-4000-8000-000000000001', 'attendee')$$,
  'an administrator cannot demote the master',
  'master administrator role cannot be changed');
select tests.refused(
  $$select public.set_user_suspended('b0000000-0000-4000-8000-000000000001', true, 'test')$$,
  'an administrator cannot suspend the master',
  'master administrator cannot be suspended');

-- Ordinary administrator capabilities and the audit trail -------------------
select public.set_user_role('b0000000-0000-4000-8000-000000000003', 'organiser');
select tests.expect(
  (select count(*) from public.profiles where id = 'b0000000-0000-4000-8000-000000000003' and role = 'organiser'),
  1, 'an administrator can change another role');
select tests.expect(
  (select count(*) from public.admin_audit_log
    where action = 'user.role'
      and target_id = 'b0000000-0000-4000-8000-000000000003'
      and actor_email = 'admin-two@oblee.test'),
  1, 'the role change is recorded with the acting administrator');

select public.set_user_suspended('b0000000-0000-4000-8000-000000000003', true, 'Spam reports');
select tests.expect(
  case when public.admin_user_detail('b0000000-0000-4000-8000-000000000003') ->> 'suspendedAt' is not null then 1 else 0 end,
  1, 'an administrator can suspend an account');
select tests.expect(
  (select count(*) from public.admin_audit_log where action = 'user.suspend'),
  1, 'the suspension is recorded');

-- Suspension blocks writes, not reads.
set role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000003', false);
select tests.refused(
  $$select public.create_event('{"title":"Blocked event","category":"party","venue":"Hall","starts_at":"2030-01-01T20:00:00Z","contacts":[{"kind":"call","caption":"Call","countryCode":"+234","value":"8012345678"}]}'::jsonb)$$,
  'a suspended account cannot publish',
  'suspended');
select tests.refused(
  $$insert into public.saved_events (user_id, event_id) values ('b0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000002')$$,
  'a suspended account cannot save events',
  'row-level security');
select tests.expect(
  (select count(*) from public.events where status = 'published'),
  2, 'a suspended account can still read events');

-- Restoring the account reopens the write paths.
set role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000002', false);
select public.set_user_suspended('b0000000-0000-4000-8000-000000000003', false, null);
select tests.expect(
  case when public.admin_user_detail('b0000000-0000-4000-8000-000000000003') ->> 'suspendedAt' is null then 1 else 0 end,
  1, 'an administrator can restore an account');
select tests.expect(
  (select count(*) from public.admin_audit_log where action = 'user.restore'),
  1, 'the restoration is recorded');

-- Non-administrators --------------------------------------------------------
set role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000003', false);

select tests.refused($$select public.admin_overview()$$, 'an attendee cannot read the overview', 'Administrators only');
select tests.refused($$select public.admin_list_users()$$, 'an attendee cannot read the user directory', 'Administrators only');
select tests.refused($$select public.admin_user_detail('b0000000-0000-4000-8000-000000000001')$$, 'an attendee cannot read a user record', 'Administrators only');
select tests.refused($$select public.admin_list_events()$$, 'an attendee cannot read the event directory', 'Administrators only');
select tests.refused($$select public.admin_event_detail('c0000000-0000-4000-8000-000000000001')$$, 'an attendee cannot read an event record', 'Administrators only');
select tests.refused($$select public.admin_series(current_date - 7, current_date)$$, 'an attendee cannot read the series', 'Administrators only');
select tests.refused($$select public.admin_breakdowns()$$, 'an attendee cannot read the breakdowns', 'Administrators only');
select tests.refused($$select public.admin_analytics()$$, 'an attendee cannot read visitor analytics', 'Administrators only');
select tests.refused($$select public.admin_storage_report()$$, 'an attendee cannot read storage metrics', 'Administrators only');
select tests.refused($$select public.admin_notification_stats()$$, 'an attendee cannot read notification stats', 'Administrators only');
select tests.refused($$select public.admin_failed_notifications()$$, 'an attendee cannot read failed deliveries', 'Administrators only');
select tests.refused($$select public.admin_list_audit()$$, 'an attendee cannot read the audit log', 'Administrators only');
select tests.refused($$select public.set_user_role('b0000000-0000-4000-8000-000000000004', 'admin')$$, 'an attendee cannot change a role', 'Administrators only');
select tests.refused($$select public.set_user_suspended('b0000000-0000-4000-8000-000000000004', true, 'x')$$, 'an attendee cannot suspend an account', 'Administrators only');
select tests.refused($$select public.admin_broadcast_notification('Hello', 'Body')$$, 'an attendee cannot broadcast', 'Administrators only');
select tests.refused($$select public.restore_event('c0000000-0000-4000-8000-000000000003')$$, 'an attendee cannot restore an event', 'Administrators only');
select tests.refused($$select public.prune_page_views(30)$$, 'an attendee cannot prune analytics', 'Administrators only');

-- The audit log and the suspension columns are invisible without the administrator role.
select tests.expect((select count(*) from public.admin_audit_log), 0, 'an attendee reads no audit rows');
select tests.refused(
  $$select suspended_at from public.profiles where id = 'b0000000-0000-4000-8000-000000000003'$$,
  'an attendee cannot read the suspension columns',
  'permission denied');
select tests.expect((select count(*) from public.page_views), 0, 'an attendee reads no page views');

-- Anonymous access ----------------------------------------------------------
set role anon;
select tests.refused($$select public.admin_overview()$$, 'an anonymous visitor cannot read the overview', 'permission denied');
select tests.refused($$select public.admin_list_users()$$, 'an anonymous visitor cannot list users', 'permission denied');
select tests.refused($$select public.admin_storage_report()$$, 'an anonymous visitor cannot read storage', 'permission denied');
select tests.refused($$select public.set_user_suspended('b0000000-0000-4000-8000-000000000004', true, 'x')$$, 'an anonymous visitor cannot suspend', 'permission denied');
select tests.refused($$select public.admin_broadcast_notification('Hello', 'Body')$$, 'an anonymous visitor cannot broadcast', 'permission denied');
select tests.refused($$select public.admin_list_audit()$$, 'an anonymous visitor cannot read the audit log', 'permission denied');
select tests.refused($$select count(*) from public.admin_audit_log$$, 'an anonymous visitor cannot select audit rows', 'permission denied');
select tests.refused($$select count(*) from public.page_views$$, 'an anonymous visitor cannot select page views', 'permission denied');
select tests.refused($$select public.prune_page_views_internal(120)$$, 'an anonymous visitor cannot run the scheduled delete', 'permission denied');

-- Page views can be recorded by anyone, but only aggregated for administrators.
select public.record_page_view('/explore', 'mobile', 'google.com', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
select public.record_page_view('/explore', 'mobile', 'google.com', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
select public.record_page_view('/events/abc', 'desktop', null, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
select public.record_page_view('/explore', 'tablet', 'x.com', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');

-- Malformed beacons are dropped rather than stored.
select public.record_page_view(null, 'mobile', null, 'cccccccccccccccccccccccccccccccc');
select public.record_page_view(repeat('a', 201), 'mobile', null, 'cccccccccccccccccccccccccccccccc');
select public.record_page_view('/explore', 'mobile', null, 'too-short');

-- Unverified master identity ------------------------------------------------
reset role;
update auth.users set email_confirmed_at = null where id = 'b0000000-0000-4000-8000-000000000001';
select tests.expect(
  case when public.is_master_user('b0000000-0000-4000-8000-000000000001') then 1 else 0 end,
  0, 'an unconfirmed address is not the master');

-- The identity check is the address, not the role column: an unconfirmed
-- address is not the master even though the stored role still grants access.
set role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000001', false);
select tests.expect(case when public.is_master_admin() then 1 else 0 end, 0, 'an unconfirmed address is not the master session');

-- Restore the fixture.
reset role;
update auth.users set email_confirmed_at = now() where id = 'b0000000-0000-4000-8000-000000000001';

-- Metrics accuracy ----------------------------------------------------------
set role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000001', false);

select tests.expect((public.admin_overview() #>> '{users,total}')::bigint, 4, 'overview counts every account');
select tests.expect((public.admin_overview() #>> '{events,published}')::bigint, 2, 'overview counts published events');
select tests.expect((public.admin_overview() #>> '{events,archived}')::bigint, 1, 'overview counts archived events');
select tests.expect((public.admin_overview() #>> '{events,cancelled}')::bigint, 1, 'overview counts cancelled events');
select tests.expect((public.admin_overview() #>> '{saves,total}')::bigint, 1, 'overview counts saved events');
select tests.expect((public.admin_overview() #>> '{reports,open}')::bigint, 1, 'overview counts open reports');
select tests.expect((public.admin_overview() #>> '{visits,views}')::bigint, 3, 'overview counts page views');
select tests.expect((public.admin_overview() #>> '{visits,visitors}')::bigint, 2, 'overview counts unique visitors');

select tests.expect(
  (select count(*) from public.admin_series(current_date - 3, current_date) where views > 0),
  1, 'the series reports today only');

select tests.expect((public.admin_list_events(null, 'Beach') #>> '{total}')::bigint, 1, 'event search matches the title');
select tests.expect((public.admin_list_events(null, null, 'concert') #>> '{total}')::bigint, 1, 'event search filters by category');
select tests.expect((public.admin_list_events(null, null, null, 'Lagos') #>> '{total}')::bigint, 2, 'event search filters by city');
select tests.expect((public.admin_list_events(null, null, null, null, false) #>> '{total}')::bigint, 1, 'event search filters by paid');
select tests.expect((public.admin_list_events('archived') #>> '{total}')::bigint, 1, 'event search filters by status');
select tests.expect((public.admin_list_events(null, null, null, null, null, null, null, 2, 0) #>> '{total}')::bigint, 4, 'event paging reports the full total');
select tests.expect(jsonb_array_length(public.admin_list_events(null, null, null, null, null, null, null, 2, 0) -> 'rows'), 2, 'event paging returns one page');

select tests.expect((select max(total_count) from public.admin_list_users('Bola')), 1, 'user search matches a name');
select tests.expect((select max(total_count) from public.admin_list_users('attendee-one')), 1, 'user search matches an email');
select tests.expect((select max(total_count) from public.admin_list_users(null, 'admin')), 2, 'user search filters by role');
select tests.expect((select count(*) from public.admin_list_users(null, null, 'suspended')), 0, 'user search filters by suspension');
select tests.expect((select count(*) from public.admin_list_users(null, null, 'all', 2, 0)), 2, 'user paging returns one page');
select tests.expect((select max(total_count) from public.admin_list_users(null, null, 'all', 2, 0)), 4, 'user paging reports the full total');

select tests.expect((public.admin_analytics() #>> '{views}')::bigint, 3, 'analytics counts views');
select tests.expect((public.admin_analytics() #>> '{visitors}')::bigint, 2, 'analytics counts unique visitors');
select tests.expect(jsonb_array_length(public.admin_analytics() -> 'pages'), 2, 'analytics lists pages');
select tests.expect((public.admin_analytics() #>> '{pages,0,views}')::bigint, 2, 'the busiest page is first');

select tests.expect(
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'page_views'
      and column_name in ('ip', 'ip_address', 'user_agent', 'user_id', 'email')),
  0, 'page views store no personal identifiers');

-- Event moderation ----------------------------------------------------------
select public.restore_event('c0000000-0000-4000-8000-000000000004');
select tests.expect(
  (select count(*) from public.events where id = 'c0000000-0000-4000-8000-000000000004' and status = 'published' and cancelled_at is null),
  1, 'an administrator can restore a cancelled event');
select tests.expect(
  (select count(*) from public.admin_audit_log where action = 'event.restore'),
  1, 'the restoration is recorded');

-- Republishing applies the same age rule as publishing.
reset role;
update public.profiles set date_of_birth = null where id = 'b0000000-0000-4000-8000-000000000004';
set role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000002', false);
select tests.refused(
  $$select public.restore_event('c0000000-0000-4000-8000-000000000003')$$,
  'an event cannot be republished for an unverified organiser',
  'verify their age');
reset role;
update public.profiles set date_of_birth = '1993-04-04' where id = 'b0000000-0000-4000-8000-000000000004';
set role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000002', false);

select public.remove_event('c0000000-0000-4000-8000-000000000003');
select tests.expect(
  (select count(*) from public.admin_audit_log where action = 'event.remove'),
  1, 'removing an event is recorded');

-- Notifications -------------------------------------------------------------
select tests.expect(
  public.admin_broadcast_notification('Platform update', 'We shipped a new dashboard.'),
  4, 'a broadcast reaches every active account');
select tests.expect(
  public.admin_broadcast_notification('Platform update', 'We shipped a new dashboard.'),
  0, 'the same announcement is never duplicated');
select tests.expect(
  (select (entry ->> 'count')::bigint
     from jsonb_array_elements(public.admin_notification_stats() -> 'byKind') entry
     where entry ->> 'kind' = 'announcement'),
  4, 'announcements are stored once per account');
select tests.expect(
  (select count(*) from public.admin_audit_log where action = 'notification.broadcast'),
  2, 'each broadcast is recorded');
select tests.expect(
  (public.admin_notification_stats() #>> '{totals,total}')::bigint, 4, 'notification totals include announcements');

-- Suspended accounts are skipped by a broadcast.
select public.set_user_suspended('b0000000-0000-4000-8000-000000000004', true, 'test');
select tests.expect(
  public.admin_broadcast_notification('Second update', 'Another note.'),
  3, 'a suspended account is skipped');
select public.set_user_suspended('b0000000-0000-4000-8000-000000000004', false, null);

-- Audit reading -------------------------------------------------------------
select tests.expect(
  (public.admin_list_audit(null, 0, 'user.suspend') #>> '{total}')::bigint, 2, 'the audit log filters by action');
select tests.expect(
  case when (public.admin_list_audit() #>> '{total}')::bigint >= 6 then 1 else 0 end,
  1, 'the audit log keeps every action');

-- Analytics pruning ---------------------------------------------------------
select tests.expect((select count(*) from public.page_views), 3, 'malformed beacons are not stored');
reset role;
update public.page_views set day = current_date - 200 where path = '/events/abc';
set role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000001', false);
select tests.expect(public.prune_page_views(120), 1, 'pruning drops rows past the retention window');
select tests.expect((select count(*) from public.page_views), 2, 'pruning keeps recent rows');

-- Abuse bounds --------------------------------------------------------------
-- The collector is reachable with the public anon key, so one visitor cannot
-- fill the day and the scheduled delete cannot be called through the API.
do $$
begin
  for i in 1..305 loop
    perform public.record_page_view('/bulk/' || i, 'mobile', null, 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee');
  end loop;
end $$;
select tests.expect(
  (select count(*) from public.page_views where visitor_hash = 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'),
  300, 'one visitor cannot record more than 300 paths a day');
select tests.expect(
  (select count(*) from public.page_views), 302, 'the daily cap leaves the rest of the table alone');

select tests.refused(
  $$select public.prune_page_views_internal(120)$$,
  'a member cannot run the scheduled delete', 'permission denied');

-- Cleanup ---------------------------------------------------------------------
-- Later suites assert against whole tables, so this suite removes its fixtures.
reset role;
delete from public.featured_events where event_id::text like 'c0000000-%';
delete from public.notifications where user_id::text like 'b0000000-%';
delete from public.page_views;
delete from public.admin_audit_log;
delete from public.saved_events where user_id::text like 'b0000000-%';
delete from public.events where id::text like 'c0000000-%';
