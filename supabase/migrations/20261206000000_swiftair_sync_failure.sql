-- Estado de la última sincronización automática, para poder avisar al usuario.
--
-- Hasta ahora, si el cron fallaba (el enlace caducaba, el proxy devolvía 500,
-- la aerolínea cambiaba el formato), el error quedaba en un `console.error` de
-- la Edge Function y nadie se enteraba: la programación se quedaba congelada y
-- el usuario seguía viendo días sin vuelos sin saber por qué.
--
-- Lo que se guarda aquí es lo mínimo para decírselo:
--   · last_sync_error:    texto legible, ya limpio de datos personales.
--   · last_sync_failed_at: cuándo ocurrió, para no avisar de algo de hace un mes.
--
-- En el camino de la reimportación manual (el botón) el error se le muestra al
-- usuario al momento, así que no hace falta guardarlo. Solo el cron, que corre
-- sin nadie mirando, necesita dejar constancia.

alter table public.swiftair_calendar_sources
  add column if not exists last_sync_error text,
  add column if not exists last_sync_failed_at timestamptz;

-- El cron no tiene sesión: se autentica con el secreto compartido en la cabecera
-- y luego llama a esta función. Va `security definer` y sin grants para
-- `anon` ni `authenticated`, así que un usuario no puede escribir el error de
-- otro ni borrarlo.
create or replace function public.record_swiftair_sync_failure(
  target_user_id uuid,
  failure_message text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.swiftair_calendar_sources
  set last_sync_error = left(coalesce(nullif(trim(failure_message), ''), 'Error desconocido'), 300),
      last_sync_failed_at = now()
  where user_id = target_user_id;
end;
$$;

revoke all on function public.record_swiftair_sync_failure(uuid, text) from public, anon, authenticated;

-- Al sincronizar bien se limpia el aviso: si no, el signo de exclamación se
-- quedaría para siempre aunque todo volviera a funcionar.
create or replace function public.clear_swiftair_sync_failure(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.swiftair_calendar_sources
  set last_sync_error = null,
      last_sync_failed_at = null
  where user_id = target_user_id
    and (last_sync_error is not null or last_sync_failed_at is not null);
end;
$$;

revoke all on function public.clear_swiftair_sync_failure(uuid) from public, anon, authenticated;
