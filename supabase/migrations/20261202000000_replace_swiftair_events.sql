-- Sync de Swiftair: reemplazo del presente/futuro + poda del pasado por edad.
--
-- Definiciones:
--   · pasado  = cualquier evento con starts_at anterior al instante actual.
--   · futuro  = starts_at >= now(). Es el único tramo que se reemplaza.
--   · pasado > p_retention_days (90 por defecto) se borra.
--     El pasado reciente NO se toca: ya ocurrió y no debe cambiar.
--
-- Contexto (verificado con el feed real y con el usuario):
--   · El ICS no trae una clave estable entre versiones de un mismo evento:
--     los 463 VEVENT del fixture tienen SEQUENCE: 0 y ninguno con
--     LAST-MODIFIED > CREATED. Un upsert por UID podría duplicar una
--     reprogramación, así que el futuro se reemplaza entero.
--   · Swiftair retira del feed eventos pasados "sin criterio". Por eso el
--     pasado no puede depender del ICS: se conserva por edad, y solo la poda
--     por antigüedad lo elimina.
--   · Si el futuro no ha cambiado (misma huella), no se escribe nada.
--
-- Todo en una función para que sea atómico y para no depender de leer entera
-- swiftair_synced_events desde el cliente (PostgREST la trunca a 1000 filas).

-- Solo invocable por service_role (la Edge Function, que ya ha validado al
-- usuario con su JWT). Nunca expuesta a authenticated/anon.
create or replace function public.replace_swiftair_events(
  p_user_id uuid,
  p_events jsonb,
  p_retention_days int default 90
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := p_user_id;
  -- Todo lo anterior a ahora es pasado; de ahí solo se conserva lo reciente.
  v_now timestamptz := now();
  v_retention_start timestamptz := now() - make_interval(days => greatest(coalesce(p_retention_days, 90), 0));
  v_existing text[];
  v_incoming text[];
  v_deleted_expired int := 0;
  v_deleted_future int := 0;
  v_inserted int := 0;
  v_ids uuid[];
  v_uids text[];
begin
  if v_user is null then
    raise exception 'user_required' using errcode = '22023';
  end if;

  -- 1) Poda: pasado (anterior a ahora) que excede la retención. No depende del
  --    feed: si Swiftair lo retiró de su ICS, aquí se borra igual.
  delete from public.schedule_events e
    using public.swiftair_synced_events s
   where s.schedule_event_id = e.id
     and s.user_id = v_user
     and e.starts_at is not null
     and e.starts_at < v_retention_start;
  get diagnostics v_deleted_expired = row_count;

  -- Huellas del futuro guardado (starts_at >= now). Se usa concat (no
  -- concat_ws) para que un firma_at nulo deje su hueco y no desplace los
  -- campos siguientes al comparar con la huella entrante.
  select coalesce(array_agg(
           concat(
             s.uid, '|',
             coalesce(to_char(e.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), ''), '|',
             coalesce(to_char(e.ends_at   at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), ''), '|',
             coalesce(to_char(e.firma_at  at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), ''), '|',
             e.label, '|',
             coalesce(e.flight_number, ''), '|',
             coalesce(e.type, ''), '|',
             e.situated::text
           )
           order by s.uid
         ), '{}')
    into v_existing
    from public.swiftair_synced_events s
    join public.schedule_events e on e.id = s.schedule_event_id
   where s.user_id = v_user
     and e.starts_at >= v_now;

  -- Huellas del feed que acaba de llegar, limitadas al mismo tramo.
  select coalesce(array_agg(
           concat(
             coalesce(item ->> 'uid', ''), '|',
             coalesce(item ->> 'starts_at', ''), '|',
             coalesce(item ->> 'ends_at', ''), '|',
             coalesce(item ->> 'firma_at', ''), '|',
             coalesce(item ->> 'label', ''), '|',
             coalesce(item ->> 'flight_number', ''), '|',
             coalesce(item ->> 'type', ''), '|',
             coalesce(item ->> 'situated', 'false')
           )
           order by coalesce(item ->> 'uid', '')
         ), '{}')
    into v_incoming
    from jsonb_array_elements(coalesce(p_events, '[]'::jsonb)) item
   where (item ->> 'starts_at')::timestamptz >= v_now;

  if v_existing = v_incoming then
    return jsonb_build_object(
      'changed', false,
      'deleted_expired', v_deleted_expired,
      'deleted', 0,
      'inserted', 0,
      'kept', coalesce(array_length(v_incoming, 1), 0)
    );
  end if;

  -- 2) Reemplazo del futuro y pasado reciente. Las referencias caen en cascada.
  delete from public.schedule_events e
    using public.swiftair_synced_events s
   where s.schedule_event_id = e.id
     and s.user_id = v_user
     and e.starts_at >= v_now;
  get diagnostics v_deleted_future = row_count;

  -- 3) Insertar el estado nuevo y enlazar cada fila con su uid en una sola
  --    sentencia: el id se genera en el CTE, así el mapeo no depende del orden
  --    de RETURNING ni de una tabla temporal.
  with new_rows as (
    select
      gen_random_uuid()                                  as id,
      coalesce(item ->> 'uid', '')                       as uid,
      (item ->> 'day')::int                              as day,
      (item ->> 'month')::int                            as month,
      (item ->> 'year')::int                             as year,
      item ->> 'label'                                   as label,
      item ->> 'description'                             as description,
      (item ->> 'starts_at')::timestamptz                as starts_at,
      (item ->> 'ends_at')::timestamptz                  as ends_at,
      item ->> 'type'                                    as type,
      item ->> 'flight_number'                           as flight_number,
      coalesce((item ->> 'situated')::boolean, false)    as situated,
      (item ->> 'firma_at')::timestamptz                 as firma_at
    from jsonb_array_elements(coalesce(p_events, '[]'::jsonb)) item
    where (item ->> 'starts_at')::timestamptz >= v_now
  ),
  inserted as (
    insert into public.schedule_events (
      id, user_id, day, month, year, label, description,
      starts_at, ends_at, type, flight_number, situated, firma_at
    )
    select id, v_user, day, month, year, label, description,
           starts_at, ends_at, type, flight_number, situated, firma_at
    from new_rows
    returning id
  ),
  linked as (
    insert into public.swiftair_synced_events
      (schedule_event_id, user_id, uid, starts_at, day, month, year)
    select i.id, v_user, n.uid, n.starts_at, n.day, n.month, n.year
    from inserted i
    join new_rows n on n.id = i.id
    returning schedule_event_id
  )
  select count(*) into v_inserted from linked;

  return jsonb_build_object(
    'changed', true,
    'deleted_expired', v_deleted_expired,
    'deleted', v_deleted_future,
    'inserted', v_inserted,
    'kept', coalesce(array_length(v_incoming, 1), 0)
  );
end;
$$;

revoke all on function public.replace_swiftair_events(uuid, jsonb, int) from public, anon, authenticated;
grant execute on function public.replace_swiftair_events(uuid, jsonb, int) to service_role;
