-- Idempotent event creation.
--
-- A network drop can hide a successful insert from the browser. The wizard now
-- sends a client-generated request id with every attempt, so a retry either
-- returns the event that already exists or creates exactly one.

alter table public.events add column if not exists request_id uuid;

create unique index if not exists events_organiser_request_idx
  on public.events (organiser_id, request_id)
  where request_id is not null;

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
  v_request uuid := nullif(payload ->> 'request_id', '')::uuid;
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

  -- A retry after a lost response must return the first event, never a second.
  if v_request is not null then
    select id into v_id
    from public.events
    where organiser_id = v_uid and request_id = v_request;
    if v_id is not null then
      return v_id;
    end if;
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

  -- Two tabs can race with the same request id; the loser returns the winner's row.
  begin
    insert into public.events (
      organiser_id, title, category, description, venue, city, starts_at, timezone,
      visibility, security_note, identity_note, hero_image_url, color_from, color_to,
      tags, is_free, ladies_free, ticket_signature, request_id, status, published_at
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
      v_request,
      'published',
      now()
    )
    returning id into v_id;
  exception when unique_violation then
    if v_request is null then
      raise;
    end if;
    select id into v_id
    from public.events
    where organiser_id = v_uid and request_id = v_request;
    if v_id is null then
      raise;
    end if;
    return v_id;
  end;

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

revoke all on function public.create_event(jsonb) from public, anon;
grant execute on function public.create_event(jsonb) to authenticated;
