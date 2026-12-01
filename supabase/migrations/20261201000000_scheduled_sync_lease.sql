-- Lease compartida para que el cron de Swiftair no se solape consigo mismo.
-- La función escribe en esta tabla con seguridad definer; los clientes no
-- tienen acceso directo (RLS activo y sin políticas ni grants).
create table if not exists public.sync_locks (
  name text primary key,
  locked_until timestamptz not null
);

alter table public.sync_locks enable row level security;

-- Explica brevemente por qué existe, para futuras migraciones.
comment on table public.sync_locks is
  'Leases de corta duración para jobs programados (evita ejecuciones solapadas).';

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

create or replace function public.release_scheduled_sync_lease()
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  delete from public.sync_locks where name = 'swiftair_cron';
$$;

revoke all on function public.release_scheduled_sync_lease() from public, anon, authenticated;
