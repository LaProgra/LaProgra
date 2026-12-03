-- Retira schedule_events.firma_airport_iata.
--
-- Por qué se borra en vez de rellenarse:
--   · Nadie la escribía: ni el cliente, ni el sync, ni ningún importador. La
--     comparación hacía `firmaAirportIata || originIata`, así que el || nunca
--     se usaba.
--   · Con piernas (el camino normal desde que existen), la firma ya se ubica
--     con `originIata` de la pierna. La columna no participa.
--   · Rellenarla obligaría a escribirla en todos los importadores, el sync y
--     los eventos manuales, y a añadirla a la huella de
--     replace_swiftair_events: eso fuerza un `changed: true` en la primera
--     sincronización de cada usuario sin que el feed cambie.
--   · En el feed real el aeropuerto de la firma coincide con el origen en
--     331 de 331 vuelos, así que aportaría cero información.
--
-- Hay que redefinir la función ANTES del drop. Postgres sí deja soltar la
-- columna (una función solo depende del tipo de su RETURN), pero la definición
-- se queda apuntando a la columna retirada y la función falla al ejecutarse
-- con "column e.firma_airport_iata does not exist".

create or replace function public.load_friend_schedule(
  friend_user_ids uuid[],
  requested_month integer,
  requested_year integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'users', coalesce(jsonb_agg(user_data order by user_data->>'username'), '[]'::jsonb)
  ) into result
  from (
    select jsonb_build_object(
      'id', p.id,
      'username', p.username,
      'base', p.base,
      'base_city', p.base_city,
      'events', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', e.id,
          'day', e.day,
          'month', e.month,
          'year', e.year,
          'startsAt', e.starts_at,
          'endsAt', e.ends_at,
          'firmaAt', e.firma_at,
          'label', e.label,
          'description', e.description,
          'type', e.type,
          'flightNumber', e.flight_number,
          'situated', e.situated,
          'source', e.source,
          'visibility', e.visibility,
          'legs', coalesce((
            select jsonb_agg(jsonb_build_object(
              'sequence', l.sequence,
              'flightNumber', l.flight_number,
              'originIata', l.origin_iata,
              'destinationIata', l.destination_iata,
              'departureAt', l.departure_at,
              'arrivalAt', l.arrival_at
            ) order by l.sequence)
            from public.schedule_event_legs l
            where l.schedule_event_id = e.id
          ), '[]'::jsonb)
        ) order by e.year, e.month, e.day, e.starts_at nulls first, e.created_at)
        from public.schedule_events e
        where e.user_id = p.id
          and (e.source <> 'manual' or e.visibility in ('friends', 'public'))
          and (
            (e.month = requested_month and e.year = requested_year)
            or (
              make_date(e.year, e.month, e.day) < make_date(requested_year, requested_month, 1)
              and not exists (
                select 1
                from public.schedule_events newer
                where newer.user_id = e.user_id
                  and (newer.source <> 'manual' or newer.visibility in ('friends', 'public'))
                  and make_date(newer.year, newer.month, newer.day) < make_date(requested_year, requested_month, 1)
                  and (
                    make_date(newer.year, newer.month, newer.day) > make_date(e.year, e.month, e.day)
                    or (
                      make_date(newer.year, newer.month, newer.day) = make_date(e.year, e.month, e.day)
                      and newer.created_at > e.created_at
                    )
                  )
              )
            )
          )
      ), '[]'::jsonb)
    ) as user_data
    from public.profiles p
    where p.id = any(friend_user_ids)
      and exists (
        select 1 from public.friend_requests r
        where r.status = 'accepted'
          and ((r.sender_id = auth.uid() and r.receiver_id = p.id)
            or (r.sender_id = p.id and r.receiver_id = auth.uid()))
      )
  ) users;

  return coalesce(result, jsonb_build_object('users', '[]'::jsonb));
end;
$$;

grant execute on function public.load_friend_schedule(uuid[], integer, integer) to authenticated;

alter table public.schedule_events
  drop column if exists firma_airport_iata;
