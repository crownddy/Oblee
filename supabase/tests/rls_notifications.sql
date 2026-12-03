-- Row Level Security and behaviour tests: notifications, preferences and
-- reminders. Run with scripts/test-rls.sh. Queries run as the role a real client
-- uses; internal assertions run as the migration owner.

\set ON_ERROR_STOP on

create schema if not exists notif_probe;
grant usage on schema notif_probe to public;

create or replace function notif_probe.refused(p_sql text, p_label text)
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
grant execute on function notif_probe.refused(text, text) to public;

-- Fixtures -------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('f1111111-1111-4111-8111-111111111111', 'notif-organiser@oblee.test',
   '{"full_name":"Ngozi Organiser","role":"organiser","date_of_birth":"1990-01-01"}'),
  ('f2222222-2222-4222-8222-222222222222', 'notif-a@oblee.test',
   '{"full_name":"Ade Attendee","role":"attendee","date_of_birth":"1995-06-15"}'),
  ('f3333333-3333-4333-8333-333333333333', 'notif-b@oblee.test',
   '{"full_name":"Bisi Attendee","role":"attendee","date_of_birth":"1994-07-20"}'),
  ('f4444444-4444-4444-8444-444444444444', 'notif-admin@oblee.test',
   '{"full_name":"Ada Admin","role":"attendee","date_of_birth":"1988-09-09"}');

alter table public.profiles disable trigger profiles_guard_role;
update public.profiles set role = 'admin' where id = 'f4444444-4444-4444-8444-444444444444';
alter table public.profiles enable trigger profiles_guard_role;

select tests.expect(
  (select count(*) from public.notification_preferences
   where user_id in (
     'f1111111-1111-4111-8111-111111111111',
     'f2222222-2222-4222-8222-222222222222',
     'f3333333-3333-4333-8333-333333333333',
     'f4444444-4444-4444-8444-444444444444')),
  4, 'every profile gets notification preferences');

insert into public.notification_category_subscriptions (user_id, category) values
  ('f2222222-2222-4222-8222-222222222222', 'party'),
  ('f2222222-2222-4222-8222-222222222222', 'music'),
  ('f3333333-3333-4333-8333-333333333333', 'church'),
  ('f3333333-3333-4333-8333-333333333333', 'free_entry');

insert into public.events (
  id, organiser_id, title, category, venue, city, starts_at, timezone,
  visibility, status, is_free, ladies_free, published_at
) values
  ('a0000000-0000-4000-8000-000000000001', 'f1111111-1111-4111-8111-111111111111',
   'Rooftop Party', 'party', 'Eko Hotel', 'Lagos',
   '2027-06-20 19:30:00+01', 'Africa/Lagos', 'public', 'published', false, true, now()),
  ('a0000000-0000-4000-8000-000000000002', 'f1111111-1111-4111-8111-111111111111',
   'Sunday Service', 'church', 'Grace Hall', 'Ibadan',
   '2027-06-27 09:00:00+01', 'Africa/Lagos', 'public', 'published', true, false, now()),
  ('a0000000-0000-4000-8000-000000000003', 'f1111111-1111-4111-8111-111111111111',
   'Afrobeats Night', 'music', 'The Zone', 'Abuja',
   '2027-07-03 20:00:00+01', 'Africa/Lagos', 'public', 'published', false, false, now());

-- Category discovery ---------------------------------------------------------
select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and kind = 'category_match'),
  2, 'A gets one alert for the party and one for the music event');
select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f3333333-3333-4333-8333-333333333333'
     and kind = 'category_match'),
  1, 'B gets one alert for the church/free event');
select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000002'),
  0, 'A is not alerted about a category they did not choose');
select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f1111111-1111-4111-8111-111111111111'),
  0, 'the organiser is never alerted about their own event');
select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000001'),
  1, 'one event produces at most one category alert');

-- Reminders ------------------------------------------------------------------
insert into public.saved_events (user_id, event_id)
values ('f2222222-2222-4222-8222-222222222222', 'a0000000-0000-4000-8000-000000000001');

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000001'),
  2, 'saving an event queues both reminders');
select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000001'
     and kind = 'day_before'
     and due_at = '2027-06-19 18:00:00+00'::timestamptz),
  1, 'day-before reminder uses 19:00 in the event timezone');
select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000001'
     and kind = 'event_day'
     and due_at = '2027-06-20 07:00:00+00'::timestamptz),
  1, 'event-day reminder uses 08:00 in the event timezone');
select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'f3333333-3333-4333-8333-333333333333'),
  0, 'a user who did not save the event gets no reminders');

-- Changing reminder times reschedules without duplicating.
set role authenticated;
select set_config('request.jwt.claim.sub', 'f2222222-2222-4222-8222-222222222222', false);
select public.set_notification_preferences(
  '{"all_enabled":true,"saved_events_enabled":true,"reminder_day_before_time":"06:15","reminder_event_day_time":"21:45","categories":["party","music"]}'::jsonb
);
reset role;

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000001'),
  2, 'changing reminder times keeps exactly two reminders');
select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000001'
     and kind = 'day_before'
     and due_at = '2027-06-19 05:15:00+00'::timestamptz),
  1, 'day-before time follows the preference');
select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000001'
     and kind = 'event_day'
     and due_at = '2027-06-20 20:45:00+00'::timestamptz),
  1, 'event-day time follows the preference');

-- Moving the event recalculates both reminders.
update public.events
set starts_at = '2027-06-21 10:00:00+01'
where id = 'a0000000-0000-4000-8000-000000000001';

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000001'
     and kind = 'day_before'
     and due_at = '2027-06-20 05:15:00+00'::timestamptz),
  1, 'moving the event recalculates the day-before reminder');
select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000001'
     and kind = 'event_day'
     and due_at = '2027-06-21 20:45:00+00'::timestamptz),
  1, 'moving the event recalculates the event-day reminder');
select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000001'),
  2, 'moving the event does not duplicate reminders');

-- Dispatch -------------------------------------------------------------------
update public.event_reminders
set due_at = now() - interval '1 minute'
where user_id = 'f2222222-2222-4222-8222-222222222222'
  and event_id = 'a0000000-0000-4000-8000-000000000001'
  and sent_at is null;

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and kind in ('reminder_day_before', 'reminder_event_day')),
  0, 'no reminder notification exists before dispatch');

select public.dispatch_due_notifications();

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and kind in ('reminder_day_before', 'reminder_event_day')),
  2, 'dispatch delivers both reminders');
select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000001'
     and sent_at is not null),
  2, 'dispatch marks reminders as sent');

select public.dispatch_due_notifications();

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and kind in ('reminder_day_before', 'reminder_event_day')),
  2, 'a second dispatch does not duplicate reminders');

-- Cancellation and archiving are distinct ------------------------------------
insert into public.events (
  id, organiser_id, title, category, venue, city, starts_at, timezone,
  visibility, status, is_free, published_at
) values
  ('a0000000-0000-4000-8000-000000000004', 'f1111111-1111-4111-8111-111111111111',
   'Cancelled Concert', 'music', 'Eko Centre', 'Lagos',
   '2027-08-01 20:00:00+01', 'Africa/Lagos', 'public', 'published', true, now()),
  ('a0000000-0000-4000-8000-000000000005', 'f1111111-1111-4111-8111-111111111111',
   'Archived Party', 'party', 'Ikoyi Hall', 'Lagos',
   '2027-08-08 20:00:00+01', 'Africa/Lagos', 'public', 'published', true, now());

insert into public.saved_events (user_id, event_id) values
  ('f2222222-2222-4222-8222-222222222222', 'a0000000-0000-4000-8000-000000000004'),
  ('f2222222-2222-4222-8222-222222222222', 'a0000000-0000-4000-8000-000000000005');

update public.event_reminders
set due_at = now() - interval '1 minute'
where user_id = 'f2222222-2222-4222-8222-222222222222'
  and event_id in ('a0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000005')
  and sent_at is null;

set role authenticated;
select set_config('request.jwt.claim.sub', 'f1111111-1111-4111-8111-111111111111', false);
select public.cancel_event('a0000000-0000-4000-8000-000000000004');
select public.archive_event('a0000000-0000-4000-8000-000000000005');
reset role;

select tests.expect(
  (select count(*) from public.event_reminders
   where event_id = 'a0000000-0000-4000-8000-000000000004' and sent_at is null),
  0, 'cancelling removes pending reminders');
select tests.expect(
  (select count(*) from public.event_reminders
   where event_id = 'a0000000-0000-4000-8000-000000000005' and sent_at is null),
  0, 'archiving removes pending reminders');
select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000004'
     and kind = 'event_cancelled'
     and title = 'Event cancelled'),
  1, 'cancellation sends its own notification');
select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000005'
     and kind = 'event_archived'
     and title = 'Event archived'),
  1, 'archiving sends a different notification');

select public.dispatch_due_notifications();

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id in ('a0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000005')
     and kind in ('reminder_day_before', 'reminder_event_day')),
  0, 'cancelled and archived events never deliver reminders');

set role anon;
select set_config('request.jwt.claim.sub', '', false);
select tests.expect(
  (select count(*) from public.events where id = 'a0000000-0000-4000-8000-000000000004'),
  0, 'a cancelled event is not visible to visitors');
select tests.expect(
  (select count(*) from public.events where id = 'a0000000-0000-4000-8000-000000000005'),
  0, 'an archived event is not visible to visitors');
reset role;

-- Event change notifications -------------------------------------------------
update public.events
set venue = 'New Venue', city = 'Abuja', is_free = true, ticket_signature = 'changed'
where id = 'a0000000-0000-4000-8000-000000000001';

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000001'
     and kind = 'event_updated'
     and body like '%venue changed to New Venue%'
     and body like '%city changed to Abuja%'
     and body like '%entry is now free%'
     and body like '%ticket information updated%'),
  1, 'venue, city, fee and ticket changes are reported together');

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000001'
     and kind = 'event_updated'),
  2, 'one update notification was added');

update public.events
set description = 'A corrected typo only'
where id = 'a0000000-0000-4000-8000-000000000001';

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000001'
     and kind = 'event_updated'),
  2, 'a description-only edit sends nothing');

-- create_event / update_event keep ladies_free and the ticket signature.
set role authenticated;
select set_config('request.jwt.claim.sub', 'f1111111-1111-4111-8111-111111111111', false);
select public.create_event('{
  "title":"Created Via RPC","category":"party","description":"A test event with enough text.",
  "venue":"RPC Hall","city":"Lagos","starts_at":"2027-09-01T20:00:00+01:00","timezone":"Africa/Lagos",
  "visibility":"public","security_note":"On-site security","identity_note":"ID required",
  "color_from":"#6a47f5","color_to":"#ff4fa3","tags":["test"],"is_free":false,"ladies_free":true,
  "tickets":[{"name":"Regular","price":5000},{"name":"VIP","price":20000}],
  "tables":[],"contacts":[{"kind":"whatsapp","caption":"Chat on WhatsApp","value":"+2348000000000"}]
}'::jsonb);
reset role;

select tests.expect(
  (select count(*) from public.events
   where title = 'Created Via RPC' and ladies_free),
  1, 'create_event stores ladies free entry');
select tests.expect(
  (select count(*) from public.events
   where title = 'Created Via RPC'
     and ticket_signature = md5('Regular:5000.00:0|VIP:20000.00:1')),
  1, 'create_event stores the ticket signature');

select id as rpc_event from public.events where title = 'Created Via RPC' \gset

insert into public.saved_events (user_id, event_id)
values ('f2222222-2222-4222-8222-222222222222', :'rpc_event');

set role authenticated;
select set_config('request.jwt.claim.sub', 'f1111111-1111-4111-8111-111111111111', false);
select public.update_event(:'rpc_event', '{
  "title":"Created Via RPC","category":"party","description":"A different description, same tickets.",
  "venue":"RPC Hall","city":"Lagos","starts_at":"2027-09-01T20:00:00+01:00","timezone":"Africa/Lagos",
  "visibility":"public","security_note":"On-site security","identity_note":"ID required",
  "color_from":"#6a47f5","color_to":"#ff4fa3","tags":["test"],"is_free":false,"ladies_free":true,
  "tickets":[{"name":"Regular","price":5000},{"name":"VIP","price":20000}],
  "tables":[],"contacts":[{"kind":"whatsapp","caption":"Chat on WhatsApp","value":"+2348000000000"}]
}'::jsonb);
select public.update_event(:'rpc_event', '{
  "title":"Created Via RPC","category":"party","description":"A different description, new VIP price.",
  "venue":"RPC Hall","city":"Lagos","starts_at":"2027-09-01T20:00:00+01:00","timezone":"Africa/Lagos",
  "visibility":"public","security_note":"On-site security","identity_note":"ID required",
  "color_from":"#6a47f5","color_to":"#ff4fa3","tags":["test"],"is_free":false,"ladies_free":true,
  "tickets":[{"name":"Regular","price":5000},{"name":"VIP","price":25000}],
  "tables":[],"contacts":[{"kind":"whatsapp","caption":"Chat on WhatsApp","value":"+2348000000000"}]
}'::jsonb);
reset role;

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = :'rpc_event'
     and kind = 'event_updated'),
  1, 'only the real ticket change produces one update notification');
select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = :'rpc_event'
     and kind = 'event_updated'
     and body like '%ticket information updated%'),
  1, 'the ticket change is described');

-- Master and saved-event switches -------------------------------------------
create temp table notif_ids_before as
select id from public.notifications
where user_id = 'f2222222-2222-4222-8222-222222222222';

set role authenticated;
select set_config('request.jwt.claim.sub', 'f2222222-2222-4222-8222-222222222222', false);
select public.set_notification_preferences(
  '{"all_enabled":false,"saved_events_enabled":true,"reminder_day_before_time":"19:00","reminder_event_day_time":"08:00","categories":["party","music"]}'::jsonb
);
reset role;

insert into public.events (
  id, organiser_id, title, category, venue, city, starts_at, timezone,
  visibility, status, is_free, published_at
) values
  ('a0000000-0000-4000-8000-000000000006', 'f1111111-1111-4111-8111-111111111111',
   'Muted Party', 'party', 'Muted Hall', 'Lagos',
   '2027-09-10 20:00:00+01', 'Africa/Lagos', 'public', 'published', true, now());

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000006'),
  0, 'master OFF suppresses category alerts');

insert into public.saved_events (user_id, event_id)
values ('f2222222-2222-4222-8222-222222222222', 'a0000000-0000-4000-8000-000000000006');

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000006'),
  0, 'master OFF suppresses new reminders');

set role authenticated;
select set_config('request.jwt.claim.sub', 'f2222222-2222-4222-8222-222222222222', false);
select public.set_notification_preferences(
  '{"all_enabled":true,"saved_events_enabled":true,"reminder_day_before_time":"19:00","reminder_event_day_time":"08:00","categories":["party","music"]}'::jsonb
);
reset role;

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000006'),
  2, 'turning notifications back on restores reminders for saved events');

set role authenticated;
select set_config('request.jwt.claim.sub', 'f2222222-2222-4222-8222-222222222222', false);
select public.set_notification_preferences(
  '{"all_enabled":true,"saved_events_enabled":false,"reminder_day_before_time":"19:00","reminder_event_day_time":"08:00","categories":["party","music"]}'::jsonb
);
reset role;

select tests.expect(
  (select count(*) from public.event_reminders
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000006'),
  0, 'saved-events OFF removes pending reminders');

insert into public.events (
  id, organiser_id, title, category, venue, city, starts_at, timezone,
  visibility, status, is_free, published_at
) values
  ('a0000000-0000-4000-8000-000000000007', 'f1111111-1111-4111-8111-111111111111',
   'Still Alerted Party', 'party', 'Alert Hall', 'Lagos',
   '2027-09-17 20:00:00+01', 'Africa/Lagos', 'public', 'published', true, now());

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_id = 'a0000000-0000-4000-8000-000000000007'
     and kind = 'category_match'),
  1, 'saved-events OFF does not stop category alerts');

set role authenticated;
select set_config('request.jwt.claim.sub', 'f2222222-2222-4222-8222-222222222222', false);
select public.set_notification_preferences(
  '{"all_enabled":true,"saved_events_enabled":true,"reminder_day_before_time":"19:00","reminder_event_day_time":"08:00","categories":["party","music"]}'::jsonb
);
reset role;

select tests.expect(
  (select count(*) from public.notifications n
   join notif_ids_before b on b.id = n.id),
  (select count(*) from notif_ids_before),
  'every notification that existed before the preference changes is still present');

-- RLS ------------------------------------------------------------------------
insert into public.notifications (id, user_id, kind, title, body, dedupe_key)
values ('b0000000-0000-4000-8000-000000000001', 'f3333333-3333-4333-8333-333333333333',
        'category_match', 'B only', 'B only', 'test:b-only');

set role authenticated;
select set_config('request.jwt.claim.sub', 'f2222222-2222-4222-8222-222222222222', false);

select tests.expect(
  (select count(*) from public.notifications where user_id <> 'f2222222-2222-4222-8222-222222222222'),
  0, 'a user cannot read another user notifications');
select tests.expect(
  (select count(*) from public.notification_preferences where user_id <> 'f2222222-2222-4222-8222-222222222222'),
  0, 'a user cannot read another user preferences');
select tests.expect(
  (select count(*) from public.notification_category_subscriptions where user_id <> 'f2222222-2222-4222-8222-222222222222'),
  0, 'a user cannot read another user subscriptions');

select notif_probe.refused('select count(*) from public.event_reminders', 'reading reminders');
select notif_probe.refused(
  $$insert into public.notifications (user_id, kind, title, body, dedupe_key)
    values ('f2222222-2222-4222-8222-222222222222', 'category_match', 'fake', 'fake', 'fake')$$,
  'inserting a notification');
select notif_probe.refused(
  $$update public.notifications set read_at = now()$$,
  'updating notifications directly');
select notif_probe.refused(
  $$update public.notification_preferences set all_enabled = false$$,
  'updating preferences directly');
select notif_probe.refused(
  $$insert into public.notification_category_subscriptions (user_id, category)
    values ('f2222222-2222-4222-8222-222222222222', 'carnival')$$,
  'inserting a subscription directly');
select notif_probe.refused('select public.dispatch_due_notifications()', 'dispatching as a user');

select public.mark_notification_read('b0000000-0000-4000-8000-000000000001');
reset role;

select tests.expect(
  (select count(*) from public.notifications
   where id = 'b0000000-0000-4000-8000-000000000001' and read_at is null),
  1, 'a user cannot mark another user notification as read');

set role authenticated;
select set_config('request.jwt.claim.sub', 'f2222222-2222-4222-8222-222222222222', false);
select public.mark_all_notifications_read();
reset role;

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222' and read_at is null),
  0, 'mark all reads every notification for that user');
select tests.expect(
  (select count(*) from public.notifications
   where id = 'b0000000-0000-4000-8000-000000000001' and read_at is null),
  1, 'mark all leaves other users untouched');

set role anon;
select set_config('request.jwt.claim.sub', '', false);
select notif_probe.refused('select count(*) from public.notifications', 'anon reading notifications');
reset role;

-- History survives removal and deletion --------------------------------------
insert into public.events (
  id, organiser_id, title, category, venue, city, starts_at, timezone,
  visibility, status, is_free, published_at
) values
  ('a0000000-0000-4000-8000-000000000008', 'f1111111-1111-4111-8111-111111111111',
   'History Event', 'party', 'History Hall', 'Lagos',
   '2027-10-01 20:00:00+01', 'Africa/Lagos', 'public', 'published', true, now());

insert into public.saved_events (user_id, event_id)
values ('f2222222-2222-4222-8222-222222222222', 'a0000000-0000-4000-8000-000000000008');

update public.event_reminders
set due_at = now() - interval '1 minute'
where user_id = 'f2222222-2222-4222-8222-222222222222'
  and event_id = 'a0000000-0000-4000-8000-000000000008'
  and sent_at is null;

select public.dispatch_due_notifications();

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_title = 'History Event'),
  3, 'the category alert and both reminders exist for the history event');

set role authenticated;
select set_config('request.jwt.claim.sub', 'f4444444-4444-4444-8444-444444444444', false);
select public.remove_event('a0000000-0000-4000-8000-000000000008');
reset role;

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_title = 'History Event'),
  3, 'removal keeps the notification history');

delete from public.events where id = 'a0000000-0000-4000-8000-000000000008';

select tests.expect(
  (select count(*) from public.notifications
   where user_id = 'f2222222-2222-4222-8222-222222222222'
     and event_title = 'History Event'
     and event_id is null),
  3, 'deleting an event keeps history and clears the link');

-- Cleanup --------------------------------------------------------------------
-- Later suites assert against the whole catalogue, so remove every fixture this
-- file created. Deleting the auth users cascades profiles, events, saves,
-- reminders, preferences and notifications.
delete from auth.users where id in (
  'f1111111-1111-4111-8111-111111111111',
  'f2222222-2222-4222-8222-222222222222',
  'f3333333-3333-4333-8333-333333333333',
  'f4444444-4444-4444-8444-444444444444'
);
