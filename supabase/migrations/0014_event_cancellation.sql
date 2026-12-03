-- Oblee 0014: event cancellation and structured discovery attributes.
--
-- Cancellation is a distinct lifecycle state from archiving: a cancelled event
-- was called off by its organiser, an archived event is simply hidden from
-- discovery. Both stay off the public catalogue, but only cancellation tells
-- saved attendees that the event will not happen.
--
-- The enum values are added here and used from 0015 onwards. Postgres will not
-- let a new enum value be used in the same transaction that adds it, so this
-- file only adds the values and the plain columns.

alter type public.event_status add value if not exists 'cancelled';
alter type public.event_category add value if not exists 'church';

alter table public.events add column if not exists cancelled_at timestamptz;
alter table public.events add column if not exists ladies_free boolean not null default false;

-- A stable fingerprint of the ticket tiers. update_event() writes it from the
-- payload before it replaces the child rows, so the AFTER UPDATE trigger can see
-- a ticket change in the same statement as the event change.
alter table public.events add column if not exists ticket_signature text not null default '';

-- Existing rows get a signature that matches what update_event() would compute:
-- name, price formatted as numeric(12,2), and position, in order.
update public.events e
set ticket_signature = coalesce((
  select md5(string_agg(
    t.name || ':' || t.price::text || ':' || t.position::text,
    '|' order by t.position
  ))
  from public.event_ticket_tiers t
  where t.event_id = e.id
), '')
where e.ticket_signature = '';
