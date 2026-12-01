-- Ejecutar una sola vez en el SQL Editor después de desplegar la Edge Function.
--
-- El secreto de cron NO se escribe nunca en este archivo: el repositorio es
-- público y cualquiera podría invocar la sincronización masiva. Para crearlo:
--
--   1. Genera uno:
--        openssl rand -hex 32
--   2. Guarda el MISMO valor en Edge Function Secrets como SWIFTAIR_CRON_SECRET:
--        Dashboard → Edge Functions → Secrets  (o `supabase secrets set`)
--   3. Sustituye <SWIFTAIR_CRON_SECRET> más abajo y ejecuta este script.
--
-- La URL del proyecto es pública (viaja en el bundle del cliente), así que no
-- hace falta ocultarla.

select vault.create_secret('https://ddqiicipnnuapvssrusk.supabase.co', 'swiftair_sync_project_url');
select vault.create_secret('<SWIFTAIR_CRON_SECRET>', 'swiftair_sync_cron_secret');

-- ─────────────────────────────────────────────────────────────────────────────
-- ROTACIÓN: cambiar el secreto sin volver a crear el job (el cron lo lee de
-- Vault en cada ejecución). Recuerda actualizar también Edge Function Secrets.
--
--   select vault.update_secret(
--     (select id from vault.secrets where name = 'swiftair_sync_cron_secret'),
--     '<NUEVO_SWIFTAIR_CRON_SECRET>'
--   );
--
-- Comprobación (sin mostrar el valor):
--
--   select name, created_at, updated_at from vault.secrets where name like 'swiftair_%';
-- ─────────────────────────────────────────────────────────────────────────────

-- Lease para que no haya dos sincronizaciones de cron a la vez. Si una tanda
-- se alarga más de un minuto (o el worker muere a medias), la siguiente
-- ejecución no arranca hasta que caduque el lease, nunca se quedan colgadas.
create or replace function public.try_scheduled_sync_lease(lease_seconds int default 300)
returns boolean
language sql
security definer
set search_path = public, pg_temp
as $$
  insert into public.sync_locks (name, locked_until)
  values ('swiftair_cron', now() + make_interval(secs => greatest(lease_seconds, 60)))
  on conflict (name) do update
    set locked_until = excluded.locked_until
    where public.sync_locks.locked_until < now()
  returning true;
$$;

revoke all on function public.try_scheduled_sync_lease(int) from public, anon, authenticated;

select cron.unschedule(jobid)
from cron.job
where jobname = 'sync-swiftair-schedules-every-minute';

select cron.schedule(
  'sync-swiftair-schedules-every-minute',
  '* * * * *',
  $$
    -- El WHERE cortocircuita: si el lease no se obtiene no se dispara la
    -- petición. El lockId avisa a la Edge Function de que el lease ya está
    -- tomado en esta misma ejecución: no debe volver a pedirlo (lo anularía).
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'swiftair_sync_project_url') || '/functions/v1/swiftair-sync',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-swiftair-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'swiftair_sync_cron_secret')
      ),
      body := jsonb_build_object('mode', 'cron', 'lockId', 48472961),
      -- De sobra para una tanda de decenas de calendarios. Si se queda corto,
      -- se pierde el código de respuesta (status_code null), no el trabajo: la
      -- función sigue corriendo y el lease evita solapes.
      timeout_milliseconds := 60000
    )
    from (select public.try_scheduled_sync_lease() as acquired) as lease
    where lease.acquired;
  $$
);
