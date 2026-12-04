-- Etiquetas que cada persona considera descanso.
--
-- Por qué existe: las aerolíneas llaman al día no trabajado de muchas formas
-- ("L", "D", "VACACIONES", "ASUNTOS PROPIOS", "DESC."…) y cada importador
-- conoce solo las suyas. Swiftair trae sus 105 códigos en swt_codes.csv,
-- Vueling tiene su tabla y de Iberia solo se sabe lo que pone el asunto.
--
-- En vez de adivinar la próxima palabra, se pregunta una vez y se guarda.
-- Lo que hay aquí manda sobre la clasificación del importador: si alguien
-- marca "ASUNTOS PROPIOS" como descanso, deja de contar como día trabajado
-- aunque el importador lo hubiera metido en `duty`.
--
-- Es una lista de etiquetas, no de códigos: se compara el label tal cual llega
-- (en mayúsculas y sin espacios sobrantes), que es lo que ve la persona.

create table if not exists public.user_rest_codes (
  user_id uuid not null references public.profiles (id) on delete cascade,
  label text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, label)
);

alter table public.user_rest_codes enable row level security;

-- Cada persona solo ve y toca las suyas.
drop policy if exists "user_rest_codes_owner" on public.user_rest_codes;
create policy "user_rest_codes_owner" on public.user_rest_codes
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

grant select, insert, delete on table public.user_rest_codes to authenticated;

-- Alta idempotente: marcar dos veces la misma etiqueta no es un error.
create or replace function public.add_rest_code(rest_label text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  normalized text := upper(btrim(coalesce(rest_label, '')));
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if normalized = '' or length(normalized) > 60 then
    raise exception 'etiqueta_invalida' using errcode = '22023';
  end if;

  insert into public.user_rest_codes (user_id, label)
  values (auth.uid(), normalized)
  on conflict (user_id, label) do nothing;
end;
$$;

create or replace function public.remove_rest_code(rest_label text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  delete from public.user_rest_codes
  where user_id = auth.uid()
    and label = upper(btrim(coalesce(rest_label, '')));
end;
$$;

-- Devuelve las etiquetas como array, que es lo que necesita el cliente.
create or replace function public.load_rest_codes()
returns text[]
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(array_agg(label order by label), '{}'::text[])
  from public.user_rest_codes
  where user_id = auth.uid();
$$;

grant execute on function public.add_rest_code(text) to authenticated;
grant execute on function public.remove_rest_code(text) to authenticated;
grant execute on function public.load_rest_codes() to authenticated;
