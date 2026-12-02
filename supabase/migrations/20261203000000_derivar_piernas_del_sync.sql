-- Piernas (schedule_event_legs) para los eventos que escribe el sync de Swiftair.
--
-- La tabla existía desde 20261031080000 y la comparación entre amigos ya la
-- leía, pero nadie la escribía: cada coincidencia se deducía partiendo el
-- label "MAD-BCN" y suponiendo el origen como base. Con esto cada vuelo del
-- feed queda con su pierna real (horas de salida y llegada incluidas).
--
-- Se hace como trigger y no ampliando la huella de replace_swiftair_events a
-- propósito: una pierna se deriva de columnas que ya forman parte de la huella
-- (flight_number, label, starts_at, ends_at). Incluirla en la huella obligaría
-- a cambiar el formato y dispararía un "changed" en la primera sincronización
-- de cada usuario aunque el feed no haya cambiado.

create or replace function public.sync_swiftair_event_leg()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_label text := upper(regexp_replace(coalesce(new.label, ''), '\s', '', 'g'));
  v_match text[];
begin
  -- Solo vuelos: "MAD-BCN" en el label, número de vuelo y las dos horas.
  if new.starts_at is null or new.ends_at is null or coalesce(new.flight_number, '') = '' then
    return new;
  end if;
  v_match := regexp_match(v_label, '^([A-Z]{3,4})-([A-Z]{3,4})$');
  if v_match is null then
    return new;
  end if;

  delete from public.schedule_event_legs where schedule_event_id = new.id;
  insert into public.schedule_event_legs
    (schedule_event_id, sequence, flight_number, origin_iata, destination_iata, departure_at, arrival_at)
  values
    (new.id, 1, new.flight_number, v_match[1], v_match[2], new.starts_at, new.ends_at);
  return new;
end;
$$;

drop trigger if exists swiftair_event_legs on public.schedule_events;
create trigger swiftair_event_legs
  after insert on public.schedule_events
  for each row execute function public.sync_swiftair_event_leg();

-- BACKFILL: Los eventos que ya están en la tabla no tienen pierna. Se rellenan una vez;
-- si no se hiciera, la comparación seguiría deduciéndolas del label hasta que
-- el feed volviera a cambiar ese vuelo.
insert into public.schedule_event_legs
  (schedule_event_id, sequence, flight_number, origin_iata, destination_iata, departure_at, arrival_at)
select e.id, 1, e.flight_number,
       (regexp_match(upper(regexp_replace(e.label, '\s', '', 'g')), '^([A-Z]{3,4})-([A-Z]{3,4})$'))[1],
       (regexp_match(upper(regexp_replace(e.label, '\s', '', 'g')), '^([A-Z]{3,4})-([A-Z]{3,4})$'))[2],
       e.starts_at, e.ends_at
  from public.schedule_events e
 where e.starts_at is not null
   and e.ends_at is not null
   and coalesce(e.flight_number, '') <> ''
   and upper(regexp_replace(e.label, '\s', '', 'g')) ~ '^[A-Z]{3,4}-[A-Z]{3,4}$'
   and not exists (select 1 from public.schedule_event_legs l where l.schedule_event_id = e.id);

revoke all on function public.sync_swiftair_event_leg() from public, anon, authenticated;
