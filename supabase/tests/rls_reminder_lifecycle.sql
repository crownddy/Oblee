-- Saved-event reminder lifecycle: save, reschedule, dispatch, claim, unsave,
-- cancellation, preferences, multiple devices and multiple events.
-- Run with scripts/test-rls.sh after the other suites.

\set ON_ERROR_STOP on

create schema if not exists lifecycle_probe;
grant usage on schema lifecycle_probe to public;

create or replace function lifecycle_probe.refused(p_sql text, p_label text)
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

grant execute on function lifecycle_probe.refused(text, text) to public;

insert into auth.users (id, email, raw_user_meta_data) values
  ('e1111111-1111-4111-8111-111111111111', 'lifecycle-organiser@oblee.test',
   '{"full_name":"Lifecycle Organiser","role":"organiser","date_of_birth":"1990-01-01"}'),
  ('e2222222-2222-4222-8222-222222222222', 'lifecycle-a@oblee.test',
   '{"full_name":"Lifecycle A","role":"attendee","date_of_birth":"1993-03-03"}'),
  ('e3333333-3333-4333-8333-333333333333', 'lifecycle-b@oblee.test',
   '{"full_name":"Lifecycle B","role":"attendee","date_of_birth":"1994-04-04"}')
on conflict (id) do nothing;

insert into public.events (
  id, organiser_id, title, category, venue, city, starts_at, timezone,
  visibility, status, is_free, published_at
) values
  ('c0000000-0000-4000-8000-000000000001', 'e1111111-1111-4111-8111-111111111111',
   'Lifecycle One', 'party', 'Eko Hotel', 'Lagos',
   '2027-06-20 19:30:00+01', 'Africa/Lagos', 'public', 'published', false, now()),
  ('c0000000-0000-4000-8000-000000000002', 'e1111111-1111-4111-8111-111111111111',
   'Lifecycle Two', 'music', 'The Zone', 'Abuja',
   '2027-06-21 20:00:00+01', 'Africa/Lagos', 'public', 'published', false, now()),
  ('c0000000-0000-4000-8000-000000000003', 'e1111111-1111-4111-8111-111111111111',
   'Lifecycle Cancelled', 'party', 'Ikoyi Hall', 'Lagos',
   '2027-07-01 20:00:00+01', 'Africa/Lagos', 'public', 'published', true, now()),
  ('c0000000-0000-4000-8000-000000000004', 'e1111111-1111-4111-8111-111111111111',
   'Lifecycle Started', 'party', 'Yaba Hall', 'Lagos',
   now() - interval '1 hour', 'Africa/Lagos', 'public', 'published', true, now()),
  ('c0000000-0000-4000-8000-000000000005', 'e1111111-1111-4111-8111-111111111111',
   'Lifecycle Orphan', 'party', 'Surulere Hall', 'Lagos',
   '2027-08-01 20:00:00+01', 'Africa/Lagos', 'public', 'published', true, now()),
  ('c0000000-0000-4000-8000-000000000006', 'e1111111-1111-4111-8111-111111111111',
   'Lifecycle Today', 'party', 'Victoria Island', 'Lagos',
   now() + interval '90 minutes', 'Africa/Lagos', 'public', 'published', true, now()),
  ('c0000000-0000-4000-8000-000000000007', 'e1111111-1111-4111-8111-111111111111',
   'Lifecycle Scoped', 'party', 'Lekki Hall', 'Lagos',
   '2027-09-01 20:00:00+01', 'Africa/Lagos', 'public', 'published', true, now())
on conflict (id) do nothing;

-- A. Saving an event queues both reminders with the member's clock time ------
insert into public.saved_events (user_id, event_id) values
  ('e2222222-2222-4222-8222-222222222222', 'c0000000-0000-4000-8000-000000000001');

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'e2222222-2222-4222-8222-222222222222'
     and event_id = 'c0000000-0000-4000-8000-000000000001'),
  2, 'saving one event queues both reminders');

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'e2222222-2222-4222-8222-222222222222'
     and event_id = 'c0000000-0000-4000-8000-000000000001'
     and kind = 'day_before'
     and due_at = '2027-06-19 18:00:00+00'::timestamptz),
  1, 'day-before reminder uses 19:00 Africa/Lagos');

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'e2222222-2222-4222-8222-222222222222'
     and event_id = 'c0000000-0000-4000-8000-000000000001'
     and kind = 'event_day'
     and due_at = '2027-06-20 07:00:00+00'::timestamptz),
  1, 'event-day reminder uses 08:00 Africa/Lagos');

-- G. Two saved events keep their own reminders.
insert into public.saved_events (user_id, event_id) values
  ('e2222222-2222-4222-8222-222222222222', 'c0000000-0000-4000-8000-000000000002');

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'e2222222-2222-4222-8222-222222222222'),
  4, 'each saved event keeps its own reminder pair');

-- B. User-configured times and time zone -------------------------------------
set role authenticated;
select set_config('request.jwt.claim.sub', 'e2222222-2222-4222-8222-222222222222', false);
select public.set_notification_preferences(
  '{"all_enabled":true,"saved_events_enabled":true,"reminder_day_before_time":"06:15","reminder_event_day_time":"21:45","timezone":"America/New_York","categories":[]}'::jsonb
);
reset role;

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'e2222222-2222-4222-8222-222222222222'),
  4, 'changing times keeps one pair per saved event');

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'e2222222-2222-4222-8222-222222222222'
     and event_id = 'c0000000-0000-4000-8000-000000000001'
     and kind = 'day_before'
     and due_at = '2027-06-19 10:15:00+00'::timestamptz),
  1, 'day-before time converts from the member time zone');

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'e2222222-2222-4222-8222-222222222222'
     and event_id = 'c0000000-0000-4000-8000-000000000001'
     and kind = 'event_day'
     and due_at = '2027-06-21 01:45:00+00'::timestamptz),
  1, 'event-day time converts from the member time zone');

-- H. Two devices: one notification, both subscriptions kept ------------------
set role authenticated;
select set_config('request.jwt.claim.sub', 'e2222222-2222-4222-8222-222222222222', false);
select public.save_push_subscription(
  'https://fcm.googleapis.com/fcm/send/lifecycle-a1', 'p256dh-key-a1', 'auth-key-a1', 'Device One'
);
select public.save_push_subscription(
  'https://fcm.googleapis.com/fcm/send/lifecycle-a2', 'p256dh-key-a2', 'auth-key-a2', 'Device Two'
);
reset role;

select tests.expect(
  (select count(*) from public.push_subscriptions
   where user_id = 'e2222222-2222-4222-8222-222222222222'),
  2, 'both devices are registered');

-- C. Due reminders dispatch once --------------------------------------------
update public.event_reminders
set due_at = now() - interval '1 minute'
where user_id = 'e2222222-2222-4222-8222-222222222222'
  and sent_at is null;

select tests.expect(public.dispatch_due_notifications(), 4, 'dispatch delivers four due reminders');

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'e2222222-2222-4222-8222-222222222222'
     and kind in ('reminder_day_before', 'reminder_event_day')),
  4, 'one notification per reminder, not per device');

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'e2222222-2222-4222-8222-222222222222'
     and event_id = 'c0000000-0000-4000-8000-000000000001'
     and title = 'Tomorrow: Lifecycle One'),
  2, 'both reminder kinds are labelled from the event date');

select tests.expect(public.dispatch_due_notifications(), 0, 'a second dispatch finds nothing due');

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'e2222222-2222-4222-8222-222222222222'
     and kind in ('reminder_day_before', 'reminder_event_day')),
  4, 'dispatching twice does not duplicate a reminder');

-- E. Claiming is leased and capped ------------------------------------------
set role service_role;
select tests.expect(
  (select count(*) from public.claim_pending_notifications(100)),
  4, 'the service role claims every pending notification once');
select tests.expect(
  (select count(*) from public.claim_pending_notifications(100)),
  0, 'an immediate second claim takes nothing');
reset role;

update public.notifications
set push_claimed_at = now() - interval '11 minutes',
    push_lease_until = now() - interval '1 minute'
where user_id = 'e2222222-2222-4222-8222-222222222222'
  and push_sent_at is null;

set role service_role;
select tests.expect(
  (select count(*) from public.claim_pending_notifications(100)),
  4, 'an expired lease is claimable again');
reset role;

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'e2222222-2222-4222-8222-222222222222'
     and push_attempts = 0),
  4, 'repeated claims do not consume delivery attempts');

update public.notifications
set push_attempts = 5, push_claimed_at = null,
    push_lease_id = null, push_lease_until = null
where user_id = 'e2222222-2222-4222-8222-222222222222'
  and push_sent_at is null;

set role service_role;
select tests.expect(
  (select count(*) from public.claim_pending_notifications(100)),
  0, 'a notification at the attempt cap is never claimed again');
reset role;

-- D. A reminder for an unsaved event is pruned, never delivered --------------
insert into public.event_reminders (user_id, event_id, kind, schedule_key, due_at)
values (
  'e2222222-2222-4222-8222-222222222222',
  'c0000000-0000-4000-8000-000000000005',
  'day_before',
  '2027-08-01 19:00:00+01',
  now() - interval '1 minute'
);

select public.dispatch_due_notifications();

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'e2222222-2222-4222-8222-222222222222'
     and event_id = 'c0000000-0000-4000-8000-000000000005'),
  0, 'a reminder without a saved event is pruned');
select tests.expect(
  (select count(*) from public.notifications
   where event_id = 'c0000000-0000-4000-8000-000000000005'),
  0, 'an unsaved event never produces a reminder notification');

-- F. Unsave before the reminder is due --------------------------------------
insert into public.saved_events (user_id, event_id) values
  ('e3333333-3333-4333-8333-333333333333', 'c0000000-0000-4000-8000-000000000005');

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'e3333333-3333-4333-8333-333333333333'
     and event_id = 'c0000000-0000-4000-8000-000000000005'),
  2, 'the second member has their own reminder pair');

delete from public.saved_events
where user_id = 'e3333333-3333-4333-8333-333333333333'
  and event_id = 'c0000000-0000-4000-8000-000000000005';

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'e3333333-3333-4333-8333-333333333333'
     and event_id = 'c0000000-0000-4000-8000-000000000005'),
  0, 'unsaving removes the pending reminders');

-- Cancellation --------------------------------------------------------------
insert into public.saved_events (user_id, event_id) values
  ('e2222222-2222-4222-8222-222222222222', 'c0000000-0000-4000-8000-000000000003');

update public.event_reminders
set due_at = now() - interval '1 minute'
where user_id = 'e2222222-2222-4222-8222-222222222222'
  and event_id = 'c0000000-0000-4000-8000-000000000003'
  and sent_at is null;

set role authenticated;
select set_config('request.jwt.claim.sub', 'e1111111-1111-4111-8111-111111111111', false);
select public.cancel_event('c0000000-0000-4000-8000-000000000003');
reset role;

select tests.expect(
  (select count(*) from public.event_reminders
   where event_id = 'c0000000-0000-4000-8000-000000000003' and sent_at is null),
  0, 'cancelling clears pending reminders');

select public.dispatch_due_notifications();

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'e2222222-2222-4222-8222-222222222222'
     and event_id = 'c0000000-0000-4000-8000-000000000003'
     and kind in ('reminder_day_before', 'reminder_event_day')),
  0, 'a cancelled event never delivers a reminder');

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'e2222222-2222-4222-8222-222222222222'
     and event_id = 'c0000000-0000-4000-8000-000000000003'
     and kind = 'event_cancelled'),
  1, 'cancellation still alerts the member');

-- An event that has already started never delivers a reminder ---------------
insert into public.saved_events (user_id, event_id) values
  ('e2222222-2222-4222-8222-222222222222', 'c0000000-0000-4000-8000-000000000004');

select public.dispatch_due_notifications();

select tests.expect(
  (select count(*) from public.event_reminders
   where event_id = 'c0000000-0000-4000-8000-000000000004' and sent_at is null),
  0, 'reminders for a started event are pruned');
select tests.expect(
  (select count(*) from public.notifications
   where event_id = 'c0000000-0000-4000-8000-000000000004'),
  0, 'a started event never delivers a reminder');

-- I. Master and saved-event switches ----------------------------------------
set role authenticated;
select set_config('request.jwt.claim.sub', 'e2222222-2222-4222-8222-222222222222', false);
select public.set_notification_preferences(
  '{"all_enabled":false,"saved_events_enabled":true,"reminder_day_before_time":"19:00","reminder_event_day_time":"08:00","timezone":"Africa/Lagos","categories":[]}'::jsonb
);
reset role;

insert into public.saved_events (user_id, event_id) values
  ('e2222222-2222-4222-8222-222222222222', 'c0000000-0000-4000-8000-000000000006');

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'e2222222-2222-4222-8222-222222222222'
     and event_id = 'c0000000-0000-4000-8000-000000000006'),
  0, 'master OFF queues no reminder');

set role authenticated;
select set_config('request.jwt.claim.sub', 'e2222222-2222-4222-8222-222222222222', false);
select public.set_notification_preferences(
  '{"all_enabled":true,"saved_events_enabled":false,"reminder_day_before_time":"19:00","reminder_event_day_time":"08:00","timezone":"Africa/Lagos","categories":[]}'::jsonb
);
reset role;

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'e2222222-2222-4222-8222-222222222222'
     and event_id = 'c0000000-0000-4000-8000-000000000006'),
  0, 'saved-events OFF queues no reminder');

-- J. Reminder headings follow the event-local date ---------------------------
select tests.expect(
  (select case when public.reminder_heading(
      ((now() at time zone 'Africa/Lagos')::date + time '23:59') at time zone 'Africa/Lagos',
      'Africa/Lagos') = 'Today: ' then 1 else 0 end),
  1, 'a same-day event is headed Today');

select tests.expect(
  (select case when public.reminder_heading(
      ((now() at time zone 'Africa/Lagos')::date + 1 + time '12:00') at time zone 'Africa/Lagos',
      'Africa/Lagos') = 'Tomorrow: ' then 1 else 0 end),
  1, 'a next-day event is headed Tomorrow');

set role authenticated;
select set_config('request.jwt.claim.sub', 'e2222222-2222-4222-8222-222222222222', false);
select public.set_notification_preferences(
  '{"all_enabled":true,"saved_events_enabled":true,"reminder_day_before_time":"00:00","reminder_event_day_time":"00:00","timezone":"Africa/Lagos","categories":[]}'::jsonb
);
reset role;

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'e2222222-2222-4222-8222-222222222222'
     and event_id = 'c0000000-0000-4000-8000-000000000006'),
  2, 'turning notifications back on restores both reminders');

update public.event_reminders
set due_at = now() - interval '1 minute'
where user_id = 'e2222222-2222-4222-8222-222222222222'
  and event_id = 'c0000000-0000-4000-8000-000000000006'
  and sent_at is null;

select public.dispatch_due_notifications();

select tests.expect(
  (select count(*) from public.notifications n
   join public.events e on e.id = n.event_id
   where n.user_id = 'e2222222-2222-4222-8222-222222222222'
     and n.event_id = 'c0000000-0000-4000-8000-000000000006'
     and n.title = case
       when (e.starts_at at time zone e.timezone)::date > (now() at time zone e.timezone)::date
         then 'Tomorrow: ' else 'Today: ' end || e.title),
  2, 'delivered reminders use the event-local heading');

-- K. The user-scoped dispatcher only touches the caller's rows --------------
insert into public.saved_events (user_id, event_id) values
  ('e3333333-3333-4333-8333-333333333333', 'c0000000-0000-4000-8000-000000000007');

update public.event_reminders
set due_at = now() - interval '1 minute'
where event_id = 'c0000000-0000-4000-8000-000000000007'
  and sent_at is null;

set role authenticated;
select set_config('request.jwt.claim.sub', 'e3333333-3333-4333-8333-333333333333', false);
select tests.expect(public.dispatch_my_due_notifications(), 2, 'the user dispatcher materialises its own reminders');
select tests.expect(public.dispatch_my_due_notifications(), 0, 'running the user dispatcher twice is safe');
reset role;

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'e3333333-3333-4333-8333-333333333333'
     and event_id = 'c0000000-0000-4000-8000-000000000007'),
  2, 'the user dispatcher wrote only the caller notifications');

-- Diagnostics ---------------------------------------------------------------
select tests.expect(
  (select (public.notification_delivery_report() -> 'tables' ->> 'push_subscriptions')::boolean)::int,
  1, 'the report sees the push subscription table');
select tests.expect(
  (select (public.notification_delivery_report() -> 'columns' ->> 'notification_preferences.timezone')::boolean)::int,
  1, 'the report sees the preference time zone');
select tests.expect(
  (select (public.notification_delivery_report() -> 'functions' ->> 'claim_pending_notifications')::boolean)::int,
  1, 'the report sees the claim function');

select tests.expect(
  (select case when (public.notification_delivery_report() -> 'scheduler') ? 'jobActive' then 1 else 0 end),
  1, 'the report exposes the job active flag');

select tests.expect(
  (select case when (public.notification_delivery_report() -> 'scheduler' ->> 'jobScheduled')::boolean
               then 0 else 1 end),
  1, 'no pg_cron job is registered in the test database');

select tests.expect(
  (select case when (public.notification_delivery_report() -> 'scheduler' ->> 'historyAvailable')::boolean
               then 0 else 1 end),
  1, 'execution history is unavailable without pg_cron');

select tests.expect(
  (select case when public.notification_delivery_report() -> 'scheduler' -> 'jobActive' = 'null'::jsonb
               then 1 else 0 end),
  1, 'an absent job reports an unknown active flag');

select tests.expect(
  (select case when public.notification_delivery_report() -> 'scheduler' -> 'lastRunAt' = 'null'::jsonb
               then 1 else 0 end),
  1, 'an absent job reports no last run');

set role authenticated;
select set_config('request.jwt.claim.sub', 'e2222222-2222-4222-8222-222222222222', false);
select lifecycle_probe.refused('select public.notification_delivery_report()', 'a member reading the schema report');
reset role;

-- Cleanup --------------------------------------------------------------------
delete from auth.users where id in (
  'e1111111-1111-4111-8111-111111111111',
  'e2222222-2222-4222-8222-222222222222',
  'e3333333-3333-4333-8333-333333333333'
);
