-- Oblee 0015: cancellation state and the write paths that maintain it.
--
-- This file uses the enum values added by 0014, so it must run after that
-- migration commits. It adds the cancelled_at invariant, the organiser-facing
-- cancel_event() RPC, and refreshes the event RPCs so they store ladies_free and
-- the ticket signature. Authorisation rules and existing behaviour are kept.

alter table public.events drop constraint if exists events_cancelled_state;
alter table public.events add constraint events_cancelled_state
  check ((status = 'cancelled') = (cancelled_at is not null));

create or replace function public.cancel_event(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_status public.event_status;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;

  select organiser_id, status into v_owner, v_status
  from public.events where id = p_event_id for update;

  if v_owner is null then
    raise exception 'Event not found.';
  end if;
  if v_owner <> auth.uid() and not public.is_admin() then
    raise exception 'You can only cancel your own events.' using errcode = '42501';
  end if;
  if v_status = 'removed' then
    raise exception 'A removed event cannot be cancelled.';
  end if;
  if v_status = 'cancelled' then
    return;
  end if;

  update public.events
  set status = 'cancelled',
      cancelled_at = now(),
      archived_at = null
  where id = p_event_id;

  delete from public.featured_events where event_id = p_event_id;
end;
$$;

revoke all on function public.cancel_event(uuid) from public, anon;
grant execute on function public.cancel_event(uuid) to authenticated;

create or replace function public.archive_event(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;

  select organiser_id into v_owner from public.events where id = p_event_id for update;
  if v_owner is null then
    raise exception 'Event not found.';
  end if;
  if v_owner <> auth.uid() and not public.is_admin() then
    raise exception 'You can only archive your own events.' using errcode = '42501';
  end if;

  update public.events
  set status = 'archived',
      archived_at = now(),
      cancelled_at = null
  where id = p_event_id and status in ('published', 'archived');

  delete from public.featured_events where event_id = p_event_id;
end;
$$;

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
  set status = 'removed',
      archived_at = null,
      cancelled_at = null
  where id = p_event_id;

  delete from public.featured_events where event_id = p_event_id;
end;
$$;

create or replace function public.create_event(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role public.user_role;
  v_id uuid;
  v_starts timestamptz;
  v_timezone text := coalesce(nullif(payload ->> 'timezone', ''), 'Africa/Lagos');
  v_is_free boolean := coalesce((payload ->> 'is_free')::boolean, true);
  v_ladies_free boolean := coalesce((payload ->> 'ladies_free')::boolean, false);
  v_ticket_signature text;
  v_ticket jsonb;
  v_table jsonb;
  v_contact jsonb;
  v_position integer := 0;
  v_contact_count integer;
begin
  if v_uid is null then
    raise exception 'Sign in to post an event.' using errcode = '42501';
  end if;

  select role into v_role from public.profiles where id = v_uid;
  if v_role is null or v_role not in ('organiser', 'admin') then
    raise exception 'Only organisers can post events.' using errcode = '42501';
  end if;

  v_starts := nullif(payload ->> 'starts_at', '')::timestamptz;
  if v_starts is null then
    raise exception 'Add a date and time for your event.';
  end if;
  if (v_starts at time zone v_timezone)::date < (now() at time zone v_timezone)::date then
    raise exception 'Pick today or a future date.';
  end if;

  if coalesce(trim(payload ->> 'title'), '') = '' or coalesce(trim(payload ->> 'venue'), '') = '' then
    raise exception 'Add an event name and a venue.';
  end if;

  v_contact_count := jsonb_array_length(coalesce(payload -> 'contacts', '[]'::jsonb));
  if v_contact_count = 0 then
    raise exception 'Add at least one RSVP contact.';
  end if;

  if not v_is_free and jsonb_array_length(coalesce(payload -> 'tickets', '[]'::jsonb)) = 0 then
    raise exception 'Pick at least one reservation mode.';
  end if;

  select coalesce(md5(string_agg(
    (t ->> 'name') || ':' || ((t ->> 'price')::numeric(12, 2))::text || ':' || (ord - 1)::text,
    '|' order by ord
  )), '')
  into v_ticket_signature
  from jsonb_array_elements(coalesce(payload -> 'tickets', '[]'::jsonb)) with ordinality as x(t, ord);

  insert into public.events (
    organiser_id, title, category, description, venue, city, starts_at, timezone,
    visibility, security_note, identity_note, hero_image_url, color_from, color_to,
    tags, is_free, ladies_free, ticket_signature, status, published_at
  )
  values (
    v_uid,
    trim(payload ->> 'title'),
    (payload ->> 'category')::public.event_category,
    coalesce(payload ->> 'description', ''),
    trim(payload ->> 'venue'),
    nullif(trim(coalesce(payload ->> 'city', '')), ''),
    v_starts,
    v_timezone,
    coalesce((payload ->> 'visibility')::public.event_visibility, 'public'),
    coalesce(payload ->> 'security_note', 'On-site security'),
    coalesce(payload ->> 'identity_note', 'ID required'),
    nullif(trim(coalesce(payload ->> 'hero_image_url', '')), ''),
    coalesce(payload ->> 'color_from', '#6a47f5'),
    coalesce(payload ->> 'color_to', '#ff4fa3'),
    array(select jsonb_array_elements_text(coalesce(payload -> 'tags', '[]'::jsonb))),
    v_is_free,
    v_ladies_free,
    v_ticket_signature,
    'published',
    now()
  )
  returning id into v_id;

  for v_ticket in select * from jsonb_array_elements(coalesce(payload -> 'tickets', '[]'::jsonb))
  loop
    insert into public.event_ticket_tiers (event_id, name, price, position)
    values (v_id, v_ticket ->> 'name', (v_ticket ->> 'price')::numeric, v_position);
    v_position := v_position + 1;
  end loop;

  v_position := 0;
  for v_table in select * from jsonb_array_elements(coalesce(payload -> 'tables', '[]'::jsonb))
  loop
    insert into public.event_tables (event_id, seats, quantity, position)
    values (v_id, (v_table ->> 'seats')::integer, (v_table ->> 'quantity')::integer, v_position);
    v_position := v_position + 1;
  end loop;

  v_position := 0;
  for v_contact in select * from jsonb_array_elements(coalesce(payload -> 'contacts', '[]'::jsonb))
  loop
    insert into public.event_contacts (event_id, kind, caption, country_code, value, position)
    values (
      v_id,
      (v_contact ->> 'kind')::public.contact_kind,
      v_contact ->> 'caption',
      coalesce(v_contact ->> 'country_code', '+234'),
      v_contact ->> 'value',
      v_position
    );
    v_position := v_position + 1;
  end loop;

  return v_id;
end;
$$;

create or replace function public.update_event(p_event_id uuid, payload jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_status public.event_status;
  v_starts timestamptz;
  v_timezone text := coalesce(nullif(payload ->> 'timezone', ''), 'Africa/Lagos');
  v_is_free boolean := coalesce((payload ->> 'is_free')::boolean, true);
  v_ladies_free boolean := coalesce((payload ->> 'ladies_free')::boolean, false);
  v_ticket_signature text;
  v_ticket jsonb;
  v_table jsonb;
  v_contact jsonb;
  v_position integer := 0;
begin
  if v_uid is null then
    raise exception 'Sign in to edit an event.' using errcode = '42501';
  end if;

  select organiser_id, status into v_owner, v_status
  from public.events where id = p_event_id for update;

  if v_owner is null then
    raise exception 'Event not found.';
  end if;
  if v_owner <> v_uid and not public.is_admin() then
    raise exception 'You can only edit your own events.' using errcode = '42501';
  end if;
  if v_status = 'removed' and not public.is_admin() then
    raise exception 'This event was removed by Oblee.' using errcode = '42501';
  end if;

  v_starts := nullif(payload ->> 'starts_at', '')::timestamptz;
  if v_starts is null then
    raise exception 'Add a date and time for your event.';
  end if;

  if jsonb_array_length(coalesce(payload -> 'contacts', '[]'::jsonb)) = 0 then
    raise exception 'Add at least one RSVP contact.';
  end if;
  if not v_is_free and jsonb_array_length(coalesce(payload -> 'tickets', '[]'::jsonb)) = 0 then
    raise exception 'Pick at least one reservation mode.';
  end if;

  select coalesce(md5(string_agg(
    (t ->> 'name') || ':' || ((t ->> 'price')::numeric(12, 2))::text || ':' || (ord - 1)::text,
    '|' order by ord
  )), '')
  into v_ticket_signature
  from jsonb_array_elements(coalesce(payload -> 'tickets', '[]'::jsonb)) with ordinality as x(t, ord);

  update public.events set
    title = trim(payload ->> 'title'),
    category = (payload ->> 'category')::public.event_category,
    description = coalesce(payload ->> 'description', ''),
    venue = trim(payload ->> 'venue'),
    city = nullif(trim(coalesce(payload ->> 'city', '')), ''),
    starts_at = v_starts,
    timezone = v_timezone,
    visibility = coalesce((payload ->> 'visibility')::public.event_visibility, 'public'),
    security_note = coalesce(payload ->> 'security_note', 'On-site security'),
    identity_note = coalesce(payload ->> 'identity_note', 'ID required'),
    hero_image_url = nullif(trim(coalesce(payload ->> 'hero_image_url', '')), ''),
    color_from = coalesce(payload ->> 'color_from', '#6a47f5'),
    color_to = coalesce(payload ->> 'color_to', '#ff4fa3'),
    tags = array(select jsonb_array_elements_text(coalesce(payload -> 'tags', '[]'::jsonb))),
    is_free = v_is_free,
    ladies_free = v_ladies_free,
    ticket_signature = v_ticket_signature
  where id = p_event_id;

  delete from public.event_ticket_tiers where event_id = p_event_id;
  for v_ticket in select * from jsonb_array_elements(coalesce(payload -> 'tickets', '[]'::jsonb))
  loop
    insert into public.event_ticket_tiers (event_id, name, price, position)
    values (p_event_id, v_ticket ->> 'name', (v_ticket ->> 'price')::numeric, v_position);
    v_position := v_position + 1;
  end loop;

  delete from public.event_tables where event_id = p_event_id;
  v_position := 0;
  for v_table in select * from jsonb_array_elements(coalesce(payload -> 'tables', '[]'::jsonb))
  loop
    insert into public.event_tables (event_id, seats, quantity, position)
    values (p_event_id, (v_table ->> 'seats')::integer, (v_table ->> 'quantity')::integer, v_position);
    v_position := v_position + 1;
  end loop;

  delete from public.event_contacts where event_id = p_event_id;
  v_position := 0;
  for v_contact in select * from jsonb_array_elements(coalesce(payload -> 'contacts', '[]'::jsonb))
  loop
    insert into public.event_contacts (event_id, kind, caption, country_code, value, position)
    values (
      p_event_id,
      (v_contact ->> 'kind')::public.contact_kind,
      v_contact ->> 'caption',
      coalesce(v_contact ->> 'country_code', '+234'),
      v_contact ->> 'value',
      v_position
    );
    v_position := v_position + 1;
  end loop;
end;
$$;

revoke all on function public.create_event(jsonb) from public, anon;
revoke all on function public.update_event(uuid, jsonb) from public, anon;
revoke all on function public.archive_event(uuid) from public, anon;
revoke all on function public.remove_event(uuid) from public, anon;

grant execute on function public.create_event(jsonb) to authenticated;
grant execute on function public.update_event(uuid, jsonb) to authenticated;
grant execute on function public.archive_event(uuid) to authenticated;
grant execute on function public.remove_event(uuid) to authenticated;
