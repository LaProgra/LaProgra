import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import EmbeddedPostgres from "embedded-postgres";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Comprueba la migración sobre un Postgres real: que la función vieja impide
// el DROP (por eso hay que redefinirla antes) y que la nueva ya no devuelve
// el campo.
const PORT = 55_438;

const leer = (name) =>
  readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), "utf8");

// La función tal como estaba antes de esta migración.
const funcionVieja = `create or replace function public.load_friend_schedule(
  friend_user_ids uuid[], requested_month integer, requested_year integer
) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('users', coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'events', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'firmaAirportIata', e.firma_airport_iata
      )) from public.schedule_events e where e.user_id = p.id), '[]'::jsonb)
  )), '[]'::jsonb))
  from public.profiles p where p.id = any(friend_user_ids);
$$;`;

const migracion = leer("20261204000000_remove_firma_airport_iata.sql");

let pg;
let db;

beforeAll(async () => {
  pg = new EmbeddedPostgres({
    databaseDir: new URL("../../../.laprogra-test-pg-2", import.meta.url).pathname,
    user: "postgres", password: "postgres", port: PORT, persistent: false,
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("test");
  db = new Client({ host: "127.0.0.1", port: PORT, user: "postgres", password: "postgres", database: "test" });
  await db.connect();
  await db.query(`do $$ begin
    if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  end $$;`);
  await db.query(`
    create table profiles (id uuid primary key, username text, base text, base_city text);
    create table schedule_events (
      id uuid primary key default gen_random_uuid(), user_id uuid,
      day int, month int, year int, label text, description text,
      starts_at timestamptz, ends_at timestamptz, type text, flight_number text,
      situated boolean, firma_at timestamptz, firma_airport_iata text,
      source text default 'imported', visibility text default 'private',
      created_at timestamptz default now());
    create table schedule_event_legs (
      id uuid primary key default gen_random_uuid(), schedule_event_id uuid,
      sequence int, flight_number text, origin_iata text, destination_iata text,
      departure_at timestamptz, arrival_at timestamptz);
    create table friend_requests (sender_id uuid, receiver_id uuid, status text);
  `);
  await db.query(funcionVieja);
}, 120_000);

afterAll(async () => {
  await db?.end();
  await pg?.stop();
});

describe("migración que retira firma_airport_iata", () => {
  it("si se suelta la columna sin redefinir la función, la función se rompe", async () => {
    // Por esto el orden de la migración importa. Postgres permite el DROP
    // (una función solo depende del tipo de su RETURN), pero la definición
    // se queda apuntando a una columna que ya no existe y falla al ejecutar.
    await db.query("alter table public.schedule_events drop column firma_airport_iata");

    await expect(
      db.query("select public.load_friend_schedule(array[]::uuid[], 9, 2026)"),
    ).rejects.toThrow(/firma_airport_iata does not exist/);

    // Se restaura para el resto de tests.
    await db.query("alter table public.schedule_events add column firma_airport_iata text");
  });

  it("la migración redefine la función y después suelta la columna", async () => {
    await db.query(migracion);

    const columna = (await db.query(
      "select count(*)::int n from information_schema.columns where table_name='schedule_events' and column_name='firma_airport_iata'",
    )).rows[0].n;
    expect(columna).toBe(0);

    // La función sigue existiendo y ya no menciona el campo.
    const definicion = (await db.query(
      "select pg_get_functiondef(oid) d from pg_proc where proname='load_friend_schedule'",
    )).rows[0].d;
    expect(definicion).not.toContain("firma_airport_iata");
  });

  it("la función nueva sigue devolviendo eventos con sus piernas", async () => {
    const userId = "00000000-0000-0000-0000-000000000009";
    const viewer = "00000000-0000-0000-0000-000000000008";
    await db.query("insert into profiles (id, username) values ($1,'amigo'),($2,'yo')", [userId, viewer]);
    await db.query("insert into friend_requests values ($2,$1,'accepted')", [userId, viewer]);
    const evento = (await db.query(
      `insert into schedule_events (user_id, day, month, year, label, starts_at, ends_at, flight_number)
       values ($1, 4, 9, 2026, 'MAD-BER', '2026-09-04T05:30:00Z', '2026-09-04T08:35:00Z', 'IB781')
       returning id`,
      [userId],
    )).rows[0].id;
    await db.query(
      `insert into schedule_event_legs (schedule_event_id, sequence, flight_number, origin_iata, destination_iata, departure_at, arrival_at)
       values ($1, 1, 'IB781', 'MAD', 'BER', '2026-09-04T05:30:00Z', '2026-09-04T08:35:00Z')`,
      [evento],
    );
    // auth.uid() no existe fuera de Supabase: se simula el rol y la función
    // mira auth.uid(), así que se define un esquema de mentira.
    await db.query("create schema if not exists auth");
    await db.query("create or replace function auth.uid() returns uuid language sql stable as $$ select $1::uuid $$".replace("$1", `'${viewer}'`));

    const { rows } = await db.query("select public.load_friend_schedule(array[$1]::uuid[], 9, 2026) r", [userId]);
    const persona = rows[0].r.users[0];

    expect(persona.events).toHaveLength(1);
    expect(persona.events[0]).not.toHaveProperty("firmaAirportIata");
    expect(persona.events[0].legs[0]).toMatchObject({ originIata: "MAD", destinationIata: "BER" });
  });
});
