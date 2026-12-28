-- Devuelve a las amistades las etiquetas que su dueño ha clasificado como descanso
-- con tipo `rest`, para que no se interpreten como turnos laborales en el calendario
-- ni en el cálculo de coincidencias. No se comparten las demás etiquetas guardadas.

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
          'type', case when exists (
            select 1
            from public.user_rest_codes rest_code
            where rest_code.user_id = e.user_id
              and rest_code.label = upper(btrim(coalesce(e.label, '')))
          ) then 'rest' else e.type end,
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

