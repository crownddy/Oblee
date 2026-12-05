-- Browser push subscriptions, user time zones, the user-scoped dispatcher and
-- the service-role claim. Run with scripts/test-rls.sh.

\set ON_ERROR_STOP on

create schema if not exists push_probe;
grant usage on schema push_probe to public;

create or replace function push_probe.refused(p_sql text, p_label text)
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
grant execute on function push_probe.refused(text, text) to public;

insert into auth.users (id, email, raw_user_meta_data) values
  ('f5555555-5555-4555-8555-555555555555', 'push-a@oblee.test',
   '{"full_name":"Push A","role":"attendee","date_of_birth":"1992-02-02"}'),
  ('f6666666-6666-4666-8666-666666666666', 'push-b@oblee.test',
   '{"full_name":"Push B","role":"attendee","date_of_birth":"1991-03-03"}'),
  ('f7777777-7777-4777-8777-777777777777', 'push-organiser@oblee.test',
   '{"full_name":"Push Organiser","role":"organiser","date_of_birth":"1989-04-04"}')
on conflict (id) do nothing;

insert into public.events (
  id, organiser_id, title, category, venue, city, starts_at, timezone,
  visibility, status, is_free, published_at
) values
  ('a0000000-0000-4000-8000-000000000009', 'f7777777-7777-4777-8777-777777777777',
   'Push Test Party', 'party', 'Push Hall', 'Lagos',
   '2027-06-20 19:30:00+01', 'Africa/Lagos', 'public', 'published', false, now())
on conflict (id) do nothing;

-- A member can save a subscription through the RPC, and only their own row is
-- readable. The encryption keys are deliberately not granted to the API role.
set role authenticated;
select set_config('request.jwt.claim.sub', 'f5555555-5555-4555-8555-555555555555', false);
select public.save_push_subscription(
  'https://fcm.googleapis.com/fcm/send/endpoint-a',
  'p256dh-key-a',
  'auth-key-a',
  'Push Test Browser'
);
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', 'f5555555-5555-4555-8555-555555555555', false);
select tests.expect(
  (select count(*) from public.push_subscriptions where user_id = 'f5555555-5555-4555-8555-555555555555'),
  1, 'a member can read their own push subscription');
select push_probe.refused(
  'select p256dh from public.push_subscriptions',
  'reading the push encryption key');
select push_probe.refused(
  $$insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
    values ('f5555555-5555-4555-8555-555555555555', 'https://fcm.googleapis.com/fcm/send/direct', 'p256dh-key-b', 'auth-key-b')$$,
  'inserting a push subscription directly');
select push_probe.refused(
  $$update public.push_subscriptions set endpoint = 'https://fcm.googleapis.com/fcm/send/changed'$$,
  'updating a push subscription directly');
reset role;

-- A second member signing in on the same browser takes ownership of the
-- endpoint; the first member can no longer read it.
set role authenticated;
select set_config('request.jwt.claim.sub', 'f6666666-6666-4666-8666-666666666666', false);
select public.save_push_subscription(
  'https://fcm.googleapis.com/fcm/send/endpoint-a',
  'p256dh-key-a',
  'auth-key-a',
  'Shared Browser'
);
reset role;

select tests.expect(
  (select count(*) from public.push_subscriptions where user_id = 'f6666666-6666-4666-8666-666666666666'),
  1, 'the shared endpoint moved to the signed-in member');
select tests.expect(
  (select count(*) from public.push_subscriptions where user_id = 'f5555555-5555-4555-8555-555555555555'),
  0, 'the previous member no longer owns the shared endpoint');

set role authenticated;
select set_config('request.jwt.claim.sub', 'f5555555-5555-4555-8555-555555555555', false);
select push_probe.refused(
  $$select public.save_push_subscription('https://evil.example.test/endpoint', 'p256dh-key-a', 'auth-key-a', null)$$,
  'saving a non-browser push endpoint');
select public.delete_push_subscription('https://fcm.googleapis.com/fcm/send/endpoint-a');
reset role;

select tests.expect(
  (select count(*) from public.push_subscriptions where user_id = 'f6666666-6666-4666-8666-666666666666'),
  1, 'a different member cannot delete the subscription');

-- User time zone: the reminder clock follows the member's zone while the
-- calendar date stays the event's date.
set role authenticated;
select set_config('request.jwt.claim.sub', 'f5555555-5555-4555-8555-555555555555', false);
select public.set_notification_preferences(
  '{"all_enabled":true,"saved_events_enabled":true,"reminder_day_before_time":"06:15","reminder_event_day_time":"21:45","timezone":"America/New_York","categories":["party"]}'::jsonb
);
reset role;

insert into public.saved_events (user_id, event_id)
values ('f5555555-5555-4555-8555-555555555555', 'a0000000-0000-4000-8000-000000000009')
on conflict do nothing;

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'f5555555-5555-4555-8555-555555555555'
     and event_id = 'a0000000-0000-4000-8000-000000000009'
     and kind = 'day_before'
     and due_at = '2027-06-19 10:15:00+00'::timestamptz),
  1, 'day-before reminder uses 06:15 in the member time zone');
select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'f5555555-5555-4555-8555-555555555555'
     and event_id = 'a0000000-0000-4000-8000-000000000009'
     and kind = 'event_day'
     and due_at = '2027-06-21 01:45:00+00'::timestamptz),
  1, 'event-day reminder uses 21:45 in the member time zone');

-- The user-scoped dispatcher materialises due reminders without a service role,
-- and running it twice does not duplicate a notification.
update public.event_reminders
set due_at = now() - interval '1 minute'
where user_id = 'f5555555-5555-4555-8555-555555555555'
  and event_id = 'a0000000-0000-4000-8000-000000000009'
  and sent_at is null;

set role authenticated;
select set_config('request.jwt.claim.sub', 'f5555555-5555-4555-8555-555555555555', false);
select public.dispatch_my_due_notifications();
select public.dispatch_my_due_notifications();
reset role;

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f5555555-5555-4555-8555-555555555555'
     and event_id = 'a0000000-0000-4000-8000-000000000009'
     and kind in ('reminder_day_before', 'reminder_event_day')),
  2, 'the user dispatcher created both reminders once');

-- Push bookkeeping is internal.
set role authenticated;
select set_config('request.jwt.claim.sub', 'f5555555-5555-4555-8555-555555555555', false);
select push_probe.refused(
  'select push_error from public.notifications',
  'reading push error details');
select push_probe.refused(
  'select push_claimed_at from public.notifications',
  'reading push claim details');
reset role;

-- The service-role claim is idempotent within its lease window.
update public.notifications set push_sent_at = now()
where push_sent_at is null and push_abandoned_at is null;

insert into public.notifications (id, user_id, kind, title, body, dedupe_key)
values ('b0000000-0000-4000-8000-000000000099', 'f5555555-5555-4555-8555-555555555555',
        'category_match', 'Push me', 'Push me', 'test:push-claim')
on conflict do nothing;

set role service_role;
select tests.expect(
  (select count(*) from public.claim_pending_notifications(100)),
  1, 'the service role claims a pending notification');
select tests.expect(
  (select count(*) from public.claim_pending_notifications(100)),
  0, 'a second claim does not take the same notification');
reset role;

select tests.expect(
  (select push_attempts from public.notifications
   where id = 'b0000000-0000-4000-8000-000000000099'),
  0, 'claiming does not consume a delivery attempt');
select tests.expect(
  (select count(*) from public.notifications
   where id = 'b0000000-0000-4000-8000-000000000099'
     and push_lease_id is not null
     and push_lease_until > now()),
  1, 'claiming takes a lease instead of an attempt');

set role anon;
select set_config('request.jwt.claim.sub', '', false);
select push_probe.refused('select count(*) from public.push_subscriptions', 'anon reading push subscriptions');
select push_probe.refused(
  $$select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/anon', 'p256dh-key-a', 'auth-key-a', null)$$,
  'anon saving a push subscription');
reset role;


-- Cleanup --------------------------------------------------------------------
delete from auth.users where id in (
  'f5555555-5555-4555-8555-555555555555',
  'f6666666-6666-4666-8666-666666666666',
  'f7777777-7777-4777-8777-777777777777'
);
