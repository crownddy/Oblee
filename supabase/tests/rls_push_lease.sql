-- Push dispatch leases, reservation accounting and state classification.
-- Run with scripts/test-rls.sh.

\set ON_ERROR_STOP on

create schema if not exists lease_probe;
grant usage on schema lease_probe to public;

create or replace function lease_probe.refused(p_sql text, p_label text)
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
    raise notice 'ok: % (%)', p_label, sqlerrm;
end;
$$;
grant execute on function lease_probe.refused(text, text) to public;

insert into auth.users (id, email, raw_user_meta_data) values
  ('c1111111-1111-4111-8111-111111111111', 'lease@oblee.test',
   '{"full_name":"Lease User","role":"attendee","date_of_birth":"1990-01-01"}')
on conflict (id) do nothing;

insert into public.notifications (id, user_id, kind, title, body, dedupe_key) values
  ('c0000000-0000-4000-8000-000000000001', 'c1111111-1111-4111-8111-111111111111',
   'category_match', 'Lease one', 'Lease one', 'lease:1'),
  ('c0000000-0000-4000-8000-000000000002', 'c1111111-1111-4111-8111-111111111111',
   'category_match', 'Lease two', 'Lease two', 'lease:2'),
  ('c0000000-0000-4000-8000-000000000003', 'c1111111-1111-4111-8111-111111111111',
   'category_match', 'Lease three', 'Lease three', 'lease:3'),
  ('c0000000-0000-4000-8000-000000000004', 'c1111111-1111-4111-8111-111111111111',
   'category_match', 'Lease four', 'Lease four', 'lease:4'),
  ('c0000000-0000-4000-8000-000000000005', 'c1111111-1111-4111-8111-111111111111',
   'category_match', 'Lease five', 'Lease five', 'lease:5'),
  ('c0000000-0000-4000-8000-000000000006', 'c1111111-1111-4111-8111-111111111111',
   'category_match', 'Lease six', 'Lease six', 'lease:6'),
  ('c0000000-0000-4000-8000-000000000007', 'c1111111-1111-4111-8111-111111111111',
   'category_match', 'Lease seven', 'Lease seven', 'lease:7')
on conflict (id) do nothing;

-- A. Legacy and v2 share one lease predicate ---------------------------------
select tests.expect(
  (select count(*) from public.claim_pending_notifications(100) where id = 'c0000000-0000-4000-8000-000000000001'),
  1, 'the legacy claim takes the notification');
select tests.expect(
  (select push_attempts from public.notifications where id = 'c0000000-0000-4000-8000-000000000001'),
  0, 'a claim does not consume a delivery attempt');
select tests.expect(
  (select count(*) from public.notifications
   where id = 'c0000000-0000-4000-8000-000000000001'
     and push_lease_id is not null and push_lease_until > now()),
  1, 'a claim takes a lease');
select tests.expect(
  (select count(*) from public.claim_pending_notifications_v2(100, gen_random_uuid(), 600)
   where id = 'c0000000-0000-4000-8000-000000000001'),
  0, 'the v2 claim cannot take a leased row');

-- B. Reservation accounting, fencing and settlement ---------------------------
update public.notifications
set push_lease_until = now() - interval '1 minute'
where id = 'c0000000-0000-4000-8000-000000000001';

select tests.expect(
  (select count(*) from public.claim_pending_notifications_v2(
     100, 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 600)
   where id = 'c0000000-0000-4000-8000-000000000001'),
  1, 'the v2 claim takes an expired lease');
select tests.expect(
  (select count(*) from public.notifications
   where id = 'c0000000-0000-4000-8000-000000000001'
     and push_lease_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'),
  1, 'the v2 claim records the supplied lease id');
select tests.expect(
  (select case when public.begin_push_attempt(
     'c0000000-0000-4000-8000-000000000001', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee')
   is null then 1 else 0 end),
  1, 'begin refuses a foreign lease');
select tests.expect(
  (select push_attempts from public.notifications where id = 'c0000000-0000-4000-8000-000000000001'),
  0, 'a refused begin consumes nothing');
select tests.expect(
  (select public.begin_push_attempt(
     'c0000000-0000-4000-8000-000000000001', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd')),
  1, 'begin reserves the first attempt');
select tests.expect(
  (select case when public.settle_push_notification(
     'c0000000-0000-4000-8000-000000000001', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
     'delivered') = 'lease_lost' then 1 else 0 end),
  1, 'settle refuses a foreign lease');
select tests.expect(
  (select push_attempts from public.notifications where id = 'c0000000-0000-4000-8000-000000000001'),
  1, 'a refused settlement keeps the reservation');
select tests.expect(
  (select case when public.settle_push_notification(
     'c0000000-0000-4000-8000-000000000001', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
     'delivered', null, 2) = 'settled' then 1 else 0 end),
  1, 'settle records provider acceptance');
select tests.expect(
  (select count(*) from public.notifications
   where id = 'c0000000-0000-4000-8000-000000000001'
     and push_sent_at is not null
     and push_lease_id is null and push_lease_until is null),
  1, 'settlement clears the lease metadata');
select tests.expect(
  (select push_requests from public.notifications where id = 'c0000000-0000-4000-8000-000000000001'),
  2, 'settlement records the provider request attempts');
select tests.expect(
  (select count(*) from public.notification_push_state
   where id = 'c0000000-0000-4000-8000-000000000001' and state = 'provider_accepted'),
  1, 'a recorded acceptance is classified as provider_accepted');
select tests.expect(
  (select case when public.settle_push_notification(
     'c0000000-0000-4000-8000-000000000001', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
     'delivered', null, 2) = 'not_pending' then 1 else 0 end),
  1, 'a second settlement reports not_pending');
select tests.expect(
  (select push_requests from public.notifications where id = 'c0000000-0000-4000-8000-000000000001'),
  2, 'a repeated settlement does not double count requests');

-- C. Skips are terminal and never abandoned -----------------------------------
update public.notifications
set push_lease_until = now() - interval '1 minute'
where id = 'c0000000-0000-4000-8000-000000000002';

select tests.expect(
  (select count(*) from public.claim_pending_notifications_v2(
     100, '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 600)
   where id = 'c0000000-0000-4000-8000-000000000002'),
  1, 'the skip case is claimed');
select public.begin_push_attempt(
  'c0000000-0000-4000-8000-000000000002', '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select public.settle_push_notification(
  'c0000000-0000-4000-8000-000000000002', '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'skipped', 'preferences_off', 0);

select tests.expect(
  (select count(*) from public.notification_push_state
   where id = 'c0000000-0000-4000-8000-000000000002' and state = 'skipped'),
  1, 'an intentional skip is classified as skipped');
select tests.expect(
  (select count(*) from public.notification_push_state
   where id = 'c0000000-0000-4000-8000-000000000002' and state = 'abandoned_automatic'),
  0, 'an intentional skip is never abandoned');

-- D. Five settled failures abandon; five unsettled reservations exhaust ------
do $$
declare
  i integer;
  v_lease uuid;
begin
  for i in 1..5 loop
    update public.notifications
       set push_next_attempt_at = null,
           push_lease_id = null,
           push_lease_until = null
     where id = 'c0000000-0000-4000-8000-000000000003';
    v_lease := gen_random_uuid();
    perform public.claim_pending_notifications_v2(100, v_lease, 600);
    perform public.begin_push_attempt('c0000000-0000-4000-8000-000000000003', v_lease);
    perform public.settle_push_notification(
      'c0000000-0000-4000-8000-000000000003', v_lease, 'failed', 'provider 500', 1);
  end loop;
end $$;

select tests.expect(
  (select push_attempts from public.notifications where id = 'c0000000-0000-4000-8000-000000000003'),
  5, 'five reservations were recorded');
select tests.expect(
  (select count(*) from public.notifications
   where id = 'c0000000-0000-4000-8000-000000000003'
     and push_abandoned_at is not null and push_sent_at is null),
  1, 'five settled failures abandon the notification');
select tests.expect(
  (select count(*) from public.notification_push_state
   where id = 'c0000000-0000-4000-8000-000000000003' and state = 'abandoned_automatic'),
  1, 'the abandonment is classified as abandoned_automatic');

do $$
declare
  i integer;
  v_lease uuid := gen_random_uuid();
begin
  update public.notifications
     set push_lease_until = now() - interval '1 minute'
   where id = 'c0000000-0000-4000-8000-000000000004';
  perform public.claim_pending_notifications_v2(100, v_lease, 600);
  for i in 1..5 loop
    perform public.begin_push_attempt('c0000000-0000-4000-8000-000000000004', v_lease);
  end loop;
  update public.notifications
     set push_lease_until = now() - interval '1 minute'
   where id = 'c0000000-0000-4000-8000-000000000004';
end $$;

select tests.expect(
  (select count(*) from public.notification_push_state
   where id = 'c0000000-0000-4000-8000-000000000004' and state = 'exhausted'),
  1, 'five unsettled reservations are exhausted');
select tests.expect(
  (select count(*) from public.notifications
   where id = 'c0000000-0000-4000-8000-000000000004' and push_abandoned_at is null),
  1, 'exhaustion never auto-abandons');
select tests.expect(
  (select count(*) from public.claim_pending_notifications_v2(100, gen_random_uuid(), 600)
   where id = 'c0000000-0000-4000-8000-000000000004'),
  0, 'an exhausted notification is not claimable');

-- E. A stale worker cannot touch a newer claim --------------------------------
do $$
declare
  v_a uuid := gen_random_uuid();
  v_b uuid := gen_random_uuid();
begin
  perform public.claim_pending_notifications_v2(100, v_a, 600);
  update public.notifications
     set push_lease_until = now() - interval '1 minute'
   where id = 'c0000000-0000-4000-8000-000000000005';
  perform public.claim_pending_notifications_v2(100, v_b, 600);

  if public.begin_push_attempt('c0000000-0000-4000-8000-000000000005', v_a) is not null then
    raise exception 'FAIL: a stale worker began an attempt';
  end if;
  if public.settle_push_notification(
       'c0000000-0000-4000-8000-000000000005', v_a, 'delivered') = 'settled' then
    raise exception 'FAIL: a stale worker settled the notification';
  end if;
  if public.release_push_lease(
       'c0000000-0000-4000-8000-000000000005', v_a, 'stale', 60) then
    raise exception 'FAIL: a stale worker released the lease';
  end if;
end $$;

select tests.expect(
  (select count(*) from public.notifications
   where id = 'c0000000-0000-4000-8000-000000000005'
     and push_lease_id is not null and push_attempts = 0),
  1, 'the newer worker keeps its lease and no attempt was consumed');

-- F. Release never consumes an attempt and latches after repeated failures ----
update public.notifications
set push_lease_until = now() - interval '1 minute'
where id = 'c0000000-0000-4000-8000-000000000006';

do $$
declare
  v_lease uuid := gen_random_uuid();
begin
  perform public.claim_pending_notifications_v2(100, v_lease, 600);
  if not public.release_push_lease(
       'c0000000-0000-4000-8000-000000000006', v_lease, 'database hiccup', 30) then
    raise exception 'FAIL: release refused the current lease';
  end if;
end $$;

select tests.expect(
  (select push_attempts from public.notifications where id = 'c0000000-0000-4000-8000-000000000006'),
  0, 'release does not consume an attempt');
select tests.expect(
  (select count(*) from public.notifications
   where id = 'c0000000-0000-4000-8000-000000000006'
     and push_lease_id is null and push_next_attempt_at > now()),
  1, 'release clears the lease and schedules a backoff');
select tests.expect(
  (select push_consecutive_failures from public.notifications where id = 'c0000000-0000-4000-8000-000000000006'),
  1, 'release counts an infrastructure failure');

update public.notifications
set push_consecutive_failures = 9, push_next_attempt_at = null, push_needs_review = false
where id = 'c0000000-0000-4000-8000-000000000006';

do $$
declare
  v_lease uuid := gen_random_uuid();
begin
  perform public.claim_pending_notifications_v2(100, v_lease, 600);
  perform public.release_push_lease('c0000000-0000-4000-8000-000000000006', v_lease, 'infra', 1);
end $$;

select tests.expect(
  (select count(*) from public.notification_push_state
   where id = 'c0000000-0000-4000-8000-000000000006' and state = 'needs_review'),
  1, 'ten consecutive failures latch the notification for review');

-- G. Operator requeue ----------------------------------------------------------
select public.requeue_push_notifications(p_state => 'exhausted', p_limit => 10);
select tests.expect(
  (select count(*) from public.notification_push_state
   where id = 'c0000000-0000-4000-8000-000000000004' and state = 'eligible'),
  1, 'requeue restores an exhausted notification to eligible');
select tests.expect(
  (select push_attempts from public.notifications where id = 'c0000000-0000-4000-8000-000000000004'),
  0, 'requeue clears the reservation count');
select tests.expect(
  (select count(*) from public.notifications
   where id = 'c0000000-0000-4000-8000-000000000004'
     and push_lease_id is null and push_lease_until is null),
  1, 'requeue clears stale lease metadata');

select public.requeue_push_notifications(p_ids => array['c0000000-0000-4000-8000-000000000006'::uuid]);
select tests.expect(
  (select count(*) from public.notification_push_state
   where id = 'c0000000-0000-4000-8000-000000000006' and state = 'eligible'),
  1, 'requeue clears the review latch');

-- H. A terminal row with stale lease metadata (old application instance) ------
update public.notifications
set push_lease_id = '99999999-9999-4999-8999-999999999999',
    push_lease_until = now() + interval '10 minutes',
    push_sent_at = now(),
    push_error = null
where id = 'c0000000-0000-4000-8000-000000000007';

select tests.expect(
  (select count(*) from public.notification_push_state
   where id = 'c0000000-0000-4000-8000-000000000007' and state = 'provider_accepted'),
  1, 'a terminal row is classified by its outcome, not by stale lease metadata');
select tests.expect(
  (select count(*) from public.notification_push_state
   where id = 'c0000000-0000-4000-8000-000000000007' and state = 'in_flight'),
  0, 'a terminal row is never reported as in flight');

-- I. States are exclusive and exhaustive --------------------------------------
select tests.expect(
  (select count(*) from public.notification_push_state),
  (select count(*) from public.notifications),
  'every notification belongs to exactly one state');
select tests.expect(
  (select count(*) from (
     select id from public.notification_push_state group by id having count(*) <> 1
   ) duplicated),
  0, 'no notification appears in two states');

-- I2. Two workers cannot claim the same notification ---------------------------
insert into public.notifications (id, user_id, kind, title, body, dedupe_key)
values ('c0000000-0000-4000-8000-0000000000aa', 'c1111111-1111-4111-8111-111111111111',
        'category_match', 'Lease race', 'Lease race', 'lease:race')
on conflict (id) do nothing;

do $$
declare
  v_a integer := -1;
  v_b integer := -1;
  v_conn text;
begin
  begin
    create extension if not exists dblink;
    v_conn := 'host=' || split_part(current_setting('unix_socket_directories'), ',', 1)
           || ' port=' || current_setting('port')
           || ' dbname=' || current_database()
           || ' user=' || current_user;
    perform dblink_connect('lease_race', v_conn);
  exception when others then
    raise notice 'skip: two-connection claim race (%)', sqlerrm;
    return;
  end;

  begin
    perform dblink_exec('lease_race', 'begin');
    select count(*) into v_a
      from dblink('lease_race',
        $q$select 1 from public.claim_pending_notifications_v2(100, 'aaaaaaaa-0000-4000-8000-00000000000a', 600) where id = 'c0000000-0000-4000-8000-0000000000aa'$q$)
        as t(x integer);
    select count(*) into v_b
      from public.claim_pending_notifications_v2(100, 'bbbbbbbb-0000-4000-8000-00000000000b', 600)
     where id = 'c0000000-0000-4000-8000-0000000000aa';
    perform dblink_exec('lease_race', 'commit');
  exception when others then
    perform dblink_exec('lease_race', 'rollback');
    perform dblink_disconnect('lease_race');
    raise;
  end;

  perform dblink_disconnect('lease_race');

  if v_a <> 1 then
    raise exception 'FAIL: the first worker did not claim the row (got %)', v_a;
  end if;
  if v_b <> 0 then
    raise exception 'FAIL: the second worker claimed a leased row (got %)', v_b;
  end if;
  raise notice 'ok: two workers cannot claim the same notification';
end $$;

-- J. Privileged operations are closed to the API roles ------------------------
set role service_role;
select tests.expect(
  (select count(*) from public.claim_pending_notifications(0)),
  0, 'the service role may call the claim entry point');
reset role;

set role anon;
select lease_probe.refused('select count(*) from public.notification_push_state', 'anon reading push state');
select lease_probe.refused('select public.claim_pending_notifications_v2(10, null, 600)', 'anon claiming');
select lease_probe.refused('select public.settle_push_notification(gen_random_uuid(), gen_random_uuid(), ''delivered'')', 'anon settling');
select lease_probe.refused('select public.requeue_push_notifications(p_limit => 1)', 'anon requeueing');
reset role;

set role authenticated;
select lease_probe.refused('select count(*) from public.notification_push_state', 'authenticated reading push state');
select lease_probe.refused('select public.begin_push_attempt(gen_random_uuid(), gen_random_uuid())', 'authenticated beginning an attempt');
select lease_probe.refused('select public.release_push_lease(gen_random_uuid(), gen_random_uuid(), ''x'', 1)', 'authenticated releasing a lease');
select lease_probe.refused('select count(*) from public.notifications where push_lease_id is not null', 'authenticated reading lease metadata');
reset role;

-- Leave no pending work behind for the suites that run after this one.
delete from public.notifications
where user_id = 'c1111111-1111-4111-8111-111111111111';
