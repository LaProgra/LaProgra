import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import EmbeddedPostgres from "embedded-postgres";
import { readFileSync } from "node:fs";

// El trigger `swiftair_event_legs` nació para que la sincronización de Swiftair
// escribiera las piernas de cada vuelo. Es AFTER INSERT sobre schedule_events,
// así que se dispara con CUALQUIER inserción: también con las que hace la
// importación de un PDF desde el cliente. El cliente, a su vez, escribe sus
// propias piernas, y el trigger ya ha escrito la secuencia 1. Resultado: la
// segunda pasada choca con unique(schedule_event_id, sequence) y PostgREST
// contesta 409. Importar un PDF de Vueling fallaba después de haber insertado
// los eventos, así que el usuario veía un error con el calendario a medias.
//
// Este test levanta un Postgres de verdad porque el fallo vive en el trigger,
// no en el cliente: un mock no lo habría visto nunca.

const PORT = 55_451;

const MIGRACION_NUEVA = readFileSync(
  new URL("../20261208000000_fix_event_legs_trigger_scope.sql", import.meta.url),
  "utf8",
);

let pg;
let db;

const ANA = "11111111-1111-1111-1111-111111111111";

// Las dos definiciones que hay en el repo, copiadas tal cual para que el test
// falle si alguien cambia el trigger y no la migración (o al revés).
const TRIGGER_ROTO = `
create or replace function public.sync_swiftair_event_leg()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_label text := upper(regexp_replace(coalesce(new.label, ''), '\\s', '', 'g'));
  v_match text[];
begin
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
`;

beforeAll(async () => {
  pg = new EmbeddedPostgres({
    databaseDir: new URL("../../../.laprogra-test-pg-5", import.meta.url).pathname,
    user: "postgres",
    password: "postgres",
    port: PORT,
    persistent: false,
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("test");
  db = new Client({
    host: "127.0.0.1",
    port: PORT,
    user: "postgres",
    password: "postgres",
    database: "test",
  });
  await db.connect();

  // Los dos roles que importan: el navegador entra como authenticated y la
  // Edge Function de sincronización como service_role.
  await db.query(`do $$ begin
    if not exists (select 1 from pg_roles where rolname='authenticated') then
      create role authenticated;
    end if;
    if not exists (select 1 from pg_roles where rolname='service_role') then
      create role service_role;
    end if;
    if not exists (select 1 from pg_roles where rolname='anon') then
      create role anon;
    end if;
  end $$;`);

  // La parte del esquema que toca este fallo, con las mismas restricciones.
  await db.query(`
    create table schedule_events (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null,
      day int not null,
      month int not null,
      year int not null,
      label text not null,
      description text,
      starts_at timestamptz,
      ends_at timestamptz,
      type text,
      flight_number text,
      situated boolean default false,
      firma_at timestamptz,
      source text not null default 'imported',
      visibility text not null default 'private',
      created_at timestamptz not null default now()
    );
    create table schedule_event_legs (
      id uuid primary key default gen_random_uuid(),
      schedule_event_id uuid not null references schedule_events(id) on delete cascade,
      sequence int not null,
      flight_number text,
      origin_iata text not null,
      destination_iata text not null,
      departure_at timestamptz,
      arrival_at timestamptz,
      unique (schedule_event_id, sequence)
    );
  `);
  // Los mismos permisos que concede la migración de piernas en producción.
  await db.query(`
    grant select, insert, update, delete on public.schedule_events to authenticated, service_role;
    grant select, insert, update, delete on public.schedule_event_legs to authenticated, service_role;
  `);

  // Se arranca con el trigger tal y como está hoy en producción, para que el
  // primer test lo reproduzca.
  await db.query(TRIGGER_ROTO);
}, 180_000);

afterAll(async () => {
  await db?.end();
  await pg?.stop();
});

// Ejecuta como otro rol, que es lo que decide si el trigger actúa. El rol del
// dueño del esquema (postgres) se salta RLS y no sirve para esto.
const como = async (rol, sql, valores = []) => {
  await db.query(`set role ${rol}`);
  try {
    return await db.query(sql, valores);
  } finally {
    await db.query("reset role");
  }
};

// Lo que hace el cliente después de insertar el evento (insertEventLegs).
const insertarPiernaDelCliente = (eventoId, origen, destino) =>
  como(
    "authenticated",
    `insert into schedule_event_legs
       (schedule_event_id, sequence, flight_number, origin_iata, destination_iata, departure_at, arrival_at)
     values ($1, 1, 'VY1234', $2, $3, '2027-03-02T08:00:00Z', '2027-03-02T09:10:00Z')`,
    [eventoId, origen, destino],
  );

const insertarVuelo = ({ rol = "authenticated", source = "imported", label = "MAD-BCN" } = {}) =>
  como(
    rol,
    `insert into schedule_events
       (user_id, day, month, year, label, starts_at, ends_at, type, flight_number, source)
     values ($1, 2, 3, 2027, $3, '2027-03-02T08:00:00Z', '2027-03-02T09:10:00Z', 'duty', 'VY1234', $2)
     returning id`,
    [ANA, source, label],
  );

const piernasDe = async (eventoId) => {
  const { rows } = await db.query(
    "select sequence, origin_iata, destination_iata from schedule_event_legs where schedule_event_id = $1 order by sequence",
    [eventoId],
  );
  return rows;
};

describe("piernas de un evento importado desde un PDF", () => {
  it("con el trigger disparándose para todo, la importación de un PDF falla", async () => {
    // Reproduce lo que veía el usuario: el evento entra y, al escribir el
    // cliente su pierna, la base contesta 23505 (409 en PostgREST).
    const { rows } = await insertarVuelo();
    // El trigger ya escribió la secuencia 1.
    expect(await piernasDe(rows[0].id)).toHaveLength(1);

    // Y el cliente escribe la suya: 409 en producción.
    await expect(insertarPiernaDelCliente(rows[0].id, "MAD", "BCN")).rejects.toMatchObject({
      code: "23505",
    });
  });

  it("el trigger nuevo solo se dispara para quien sincroniza", async () => {
    // La migración nueva reescribe la función; el trigger es el mismo.
    await db.query(MIGRACION_NUEVA);

    const { rows } = await insertarVuelo();
    expect(await piernasDe(rows[0].id)).toEqual([]);

    // El cliente, ahora sí, escribe la suya sin chocar.
    await insertarPiernaDelCliente(rows[0].id, "MAD", "BCN");
    expect(await piernasDe(rows[0].id)).toEqual([
      { sequence: 1, origin_iata: "MAD", destination_iata: "BCN" },
    ]);
  });

  it("la sincronización de Swiftair sigue generando su pierna", async () => {
    // La Edge Function entra como service_role; es lo que distingue al feed.
    const { rows } = await insertarVuelo({
      rol: "service_role",
      source: "swiftair",
      label: "BCN-AGP",
    });

    expect(await piernasDe(rows[0].id)).toEqual([
      { sequence: 1, origin_iata: "BCN", destination_iata: "AGP" },
    ]);
  });
});
