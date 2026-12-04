-- Arregla el trigger que escribe las piernas de un vuelo.
--
-- El trigger `swiftair_event_legs` se creó para la sincronización de Swiftair:
-- cuando el feed deja un vuelo en `schedule_events`, alguien tiene que rellenar
-- `schedule_event_legs` con su tramo. Pero se definió como AFTER INSERT sobre
-- la tabla entera, sin mirar de dónde venía la fila, y esa tabla no es solo del
-- feed: también recibe las importaciones de PDF y los eventos manuales.
--
-- El cliente, por su parte, escribe sus propias piernas con insertEventLegs.
-- Así que en una importación de PDF pasaba esto:
--
--   1. el INSERT del evento dispara el trigger, que escribe la secuencia 1;
--   2. el cliente inserta su pierna, secuencia 1 del mismo evento;
--   3. choca con unique(schedule_event_id, sequence) → 409.
--
-- Y el fallo llegaba DESPUÉS de insertar los eventos, así que el usuario veía
-- un error con el calendario a medio guardar.
--
-- El criterio no puede ser la columna `source`: el cliente también escribe
-- eventos con source 'imported' y 'manual', y el feed no es el único que trae
-- vuelos. Lo que sí distingue los dos casos es QUIÉN ejecuta el insert:
-- `replace_swiftair_events` la ejecuta la Edge Function con service_role y
-- todo lo que viene del navegador entra como authenticated. El rol no se puede
-- falsear desde el cliente ni depende de que el llamante rellene una columna.
--
-- Para leer ese rol hay que quitarle el SECURITY DEFINER a la función: dentro
-- de una función definer, current_user es el dueño (postgres) y no quien
-- dispara el trigger. Así se comprobó en un Postgres real:
--
--   definer → current_user = postgres, se importe desde donde se importe
--   invoker → current_user = authenticated (navegador) / service_role (feed)
--
-- Sin definer la función corre con los permisos de quien inserta, así que
-- necesita escritura sobre schedule_event_legs; los dos roles ya la tienen
-- (grant de 20261031080000). Se mantiene el search_path fijo, que sigue
-- haciendo falta para no depender del que traiga la sesión.
--
-- No hace falta limpiar nada: una importación que chocó dejó los eventos sin
-- pierna (o con la del trigger, que es la misma que escribiría el cliente), y
-- la siguiente importación borra y reinserta el mes, con lo que las piernas
-- caen por la clave ajena y se vuelven a escribir bien.

create or replace function public.sync_swiftair_event_leg()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_label text := upper(regexp_replace(coalesce(new.label, ''), '\s', '', 'g'));
  v_match text[];
begin
  -- Solo el feed. El cliente escribe sus propias piernas; si el trigger
  -- interviniera también, chocarían por la secuencia 1.
  if current_user <> 'service_role' then
    return new;
  end if;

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

revoke all on function public.sync_swiftair_event_leg() from public, anon, authenticated;
