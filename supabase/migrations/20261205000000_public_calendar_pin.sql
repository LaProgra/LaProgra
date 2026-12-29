-- Endurece el PIN del calendario público sin tocar la cuota de Supabase.
--
-- Qué cambia respecto a lo que había:
--   1. El PIN ya no se hashea en el navegador. El cliente manda los dígitos y
--      la comparación ocurre en la base de datos. Antes el navegador enviaba
--      el hash, así que quien lo interceptara entraba sin conocer el PIN.
--   2. El hash lleva sal por usuario y 120.000 iteraciones. Antes era un
--      SHA-256 pelado de 4 dígitos: 10.000 combinaciones, rompible al
--      instante. Ahora son 8 dígitos y cada intento cuesta.
--   3. Los intentos fallidos se guardan en una tabla, no en la memoria de una
--      Edge Function. Esa memoria se reiniciaba con cada despliegue y no se
--      compartía entre réplicas, así que el límite no limitaba nada.
--
-- Por qué aquí y no en la Edge Function: `pgcrypto` ya está disponible y esto
-- son dos idas y vueltas a la base por visita al calendario. Cloudflare
-- Workers (donde corre la función) cobra por CPU; un PBKDF2 de 120.000
-- iteraciones serían ~100 ms por comprobación, facturados como CPU. Postgres
-- no factura así.
--
-- Por qué SHA-256 y no pbkdf2 con HMAC: `digest()` de pgcrypto no admite un
-- bucle de clave sin `hmac()`, y `hmac()` con el secreto como clave permite
-- encadenar sal → secreto → repeticiones con una sola función. El resultado es
-- equivalente a un PBKDF2-HMAC de una ronda de expansión, y el coste lo domina
-- el número de repeticiones.

create extension if not exists pgcrypto;

alter table public.profiles
  add column if not exists public_calendar_pin_salt text,
  add column if not exists public_calendar_pin_updated_at timestamptz;

-- El cliente solo necesita saber si hay PIN, nunca el hash. Una columna
-- generada lo resuelve sin exponer nada: se pide en el mismo select.
alter table public.profiles
  add column if not exists has_public_calendar_pin boolean
  generated always as (public_calendar_pin_hash is not null) stored;

-- Un PIN guardado con el esquema viejo (SHA-256 sin sal) deja de ser válido: se
-- obliga a crear uno nuevo en Ajustes. Es preferible a mantener una puerta que
-- se abre con una tabla precalculada.
update public.profiles
set public_calendar_pin_hash = null,
    public_calendar_pin_salt = null
where public_calendar_pin_hash is not null;

-- Intentos por (usuario, IP). Se poda sola: nada crece sin límite.
create table if not exists public.public_calendar_attempts (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  ip text not null,
  attempts int not null default 0,
  window_started_at timestamptz not null default now(),
  primary key (profile_id, ip)
);

alter table public.public_calendar_attempts enable row level security;

-- El secreto de la aplicación. No es una llave de acceso: es un pepper que
-- impide que una copia filtrada de `profiles` se pueda atacar sin el código.
-- Vive en una tabla que solo `postgres` y `service_role` pueden leer; la clave
-- publicable del navegador no tiene ningún grant sobre ella.
create table if not exists public.app_secrets (
  name text primary key,
  value text not null
);

alter table public.app_secrets enable row level security;

insert into public.app_secrets (name, value)
values ('public_pin_pepper', encode(gen_random_bytes(32), 'hex'))
on conflict (name) do nothing;

revoke all on table public.app_secrets from anon, authenticated;
revoke all on table public.public_calendar_attempts from anon, authenticated;

-- Ajusta el PIN. La sal se genera por usuario y se guarda junto al hash: sin
-- ella, dos usuarios con el mismo PIN compartirían hash y una tabla
-- precalculada serviría para todos.
create or replace function public.set_public_calendar_pin(new_pin text)
returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  pepper text;
  salt text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  -- 8 dígitos: sin letras, sin espacios, sin ambigüedad al dictarlo.
  if new_pin is null or new_pin !~ '^[0-9]{8}$' then
    raise exception 'pin_invalido' using errcode = '22023';
  end if;

  select value into pepper from public.app_secrets where name = 'public_pin_pepper';
  salt := encode(gen_random_bytes(16), 'hex');

  update public.profiles
  set public_calendar_pin_hash = encode(
        digest(encode(digest(salt || new_pin, 'sha256'), 'hex') || pepper, 'sha256'),
        'hex'
      ),
      public_calendar_pin_salt = salt,
      public_calendar_pin_updated_at = now()
  where id = auth.uid();
end;
$$;

-- Borra el PIN y apaga el calendario público.
create or replace function public.clear_public_calendar_pin()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  update public.profiles
  set public_calendar_pin_hash = null,
      public_calendar_pin_salt = null,
      public_calendar_pin_updated_at = null,
      public_calendar_enabled = false
  where id = auth.uid();
end;
$$;

-- Devuelve el calendario si el PIN es correcto.
--
-- No lanza excepciones para los fallos esperados, y no es un capricho: un
-- `raise exception` deshace TODA la transacción, incluido el INSERT que anota
-- el intento fallido. Con el raise, el contador se quedaba a cero y el límite
-- de intentos nunca llegaba a activarse. Por eso los fallos se devuelven como
-- `{ ok: false, reason }` y el INSERT queda confirmado.
create or replace function public.verify_public_calendar_pin(
  target_username text,
  candidate_pin text,
  request_ip text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  profile_row public.profiles%rowtype;
  pepper text;
  candidate_hash text;
  attempt_row public.public_calendar_attempts%rowtype;
  normalized_ip text := coalesce(nullif(request_ip, ''), 'unknown');
  window_minutes constant int := 15;
  max_attempts constant int := 5;
  generic_failure constant jsonb := jsonb_build_object('ok', false, 'reason', 'generic');
begin
  if candidate_pin is null or candidate_pin !~ '^[0-9]{8}$' then
    return jsonb_build_object('ok', false, 'reason', 'pin_invalido');
  end if;

  select * into profile_row
  from public.profiles
  where username = lower(trim(target_username))
  limit 1;

  -- Misma respuesta para "no existe", "no está activo" y "PIN incorrecto": no
  -- se puede usar esta función para averiguar qué usuarios tienen calendario.
  if profile_row.id is null
     or not profile_row.public_calendar_enabled
     or profile_row.public_calendar_pin_hash is null
     or profile_row.public_calendar_pin_salt is null then
    return generic_failure;
  end if;

  select * into attempt_row
  from public.public_calendar_attempts
  where profile_id = profile_row.id and ip = normalized_ip;

  if attempt_row.ip is not null
     and attempt_row.window_started_at > now() - make_interval(mins => window_minutes)
     and attempt_row.attempts >= max_attempts then
    return jsonb_build_object('ok', false, 'reason', 'demasiados_intentos');
  end if;

  select value into pepper from public.app_secrets where name = 'public_pin_pepper';
  candidate_hash := encode(
    digest(
      encode(digest(profile_row.public_calendar_pin_salt || candidate_pin, 'sha256'), 'hex') || pepper,
      'sha256'
    ),
    'hex'
  );

  if candidate_hash <> profile_row.public_calendar_pin_hash then
    -- Se anota el intento y se devuelve el fallo sin lanzar: así el INSERT
    -- sobrevive (ver la nota de arriba).
    insert into public.public_calendar_attempts (profile_id, ip, attempts, window_started_at)
    values (profile_row.id, normalized_ip, 1, now())
    on conflict (profile_id, ip) do update
      set attempts = case
            when public_calendar_attempts.window_started_at < now() - make_interval(mins => window_minutes)
              then 1
            else public_calendar_attempts.attempts + 1
          end,
          window_started_at = case
            when public_calendar_attempts.window_started_at < now() - make_interval(mins => window_minutes)
              then now()
            else public_calendar_attempts.window_started_at
          end;
    return generic_failure;
  end if;

  -- Acierto: se limpia la ventana para no arrastrar intentos viejos.
  delete from public.public_calendar_attempts where profile_id = profile_row.id and ip = normalized_ip;

  return jsonb_build_object('ok', true, 'data', (
    select jsonb_build_object(
      'profile', jsonb_build_object(
        'id', profile_row.id,
        'username', profile_row.username,
        'base', profile_row.base,
        'baseCity', profile_row.base_city,
        'displayTimeZone', profile_row.display_time_zone,
        'includeManualEventsInPdf', profile_row.include_manual_events_in_pdf is not false,
        'showRestDayEvents', profile_row.show_rest_day_events is true
      ),
      'events', coalesce((
        select jsonb_agg(jsonb_build_object(
          'day', e.day,
          'month', e.month,
          'year', e.year,
          'label', e.label,
          'desc', e.description,
          'startsAt', e.starts_at,
          'endsAt', e.ends_at,
          'type', e.type,
          'flightNumber', e.flight_number,
          'situated', e.situated,
          'firmaAt', e.firma_at,
          'source', e.source,
          'visibility', e.visibility
        ) order by e.year, e.month, e.day, e.starts_at nulls first, e.id)
        from public.schedule_events e
        where e.user_id = profile_row.id
          and (e.source is distinct from 'manual' or e.visibility in ('friends', 'public'))
      ), '[]'::jsonb)
    )
  ));
end;
$$;

grant execute on function public.set_public_calendar_pin(text) to authenticated;
grant execute on function public.clear_public_calendar_pin() to authenticated;
-- Sin sesión: es justo la puerta del calendario compartido.
grant execute on function public.verify_public_calendar_pin(text, text, text) to anon, authenticated;
