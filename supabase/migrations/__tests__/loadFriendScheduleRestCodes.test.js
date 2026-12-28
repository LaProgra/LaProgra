import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import EmbeddedPostgres from "embedded-postgres";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PORT = 55_441;
const migration = readFileSync(
  fileURLToPath(
    new URL("../20261209000000_friend_schedule_respect_rest_codes.sql", import.meta.url),
  ),
  "utf8",
);

const friendId = "00000000-0000-0000-0000-000000000071";
const viewerId = "00000000-0000-0000-0000-000000000072";

let postgres;
let db;

beforeAll(async () => {
  postgres = new EmbeddedPostgres({
    databaseDir: new URL("../../../.laprogra-test-pg-rest-codes", import.meta.url).pathname,
    user: "postgres",
    password: "postgres",
    port: PORT,
    persistent: false,
  });
  await postgres.initialise();
  await postgres.start();
  await postgres.createDatabase("test");
  db = new Client({
    host: "127.0.0.1",
    port: PORT,
    user: "postgres",
    password: "postgres",
    database: "test",
  });
  await db.connect();
  await db.query(`do $$ begin
    if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  end $$;`);
  await db.query(`
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select '${viewerId}'::uuid $$;
    create table profiles (id uuid primary key, username text, base text, base_city text);
    create table schedule_events (
      id uuid primary key, user_id uuid, day int, month int, year int, label text,
      description text, starts_at timestamptz, ends_at timestamptz, type text,
      flight_number text, situated boolean, firma_at timestamptz,
      source text default 'imported', visibility text default 'private',
      created_at timestamptz default now());
    create table schedule_event_legs (
      schedule_event_id uuid, sequence int, flight_number text, origin_iata text,
      destination_iata text, departure_at timestamptz, arrival_at timestamptz);
    create table friend_requests (sender_id uuid, receiver_id uuid, status text);
    create table user_rest_codes (user_id uuid, label text);
  `);
  await db.query(migration);
}, 120_000);

afterAll(async () => {
  await db?.end();
  await postgres?.stop();
});

describe("load_friend_schedule respeta las etiquetas de descanso de cada amistad", () => {
  it("devuelve como descanso las etiquetas clasificadas por su dueño", async () => {
    await db.query(
      "insert into profiles (id, username, base) values ($1, 'amiga', 'MAD'), ($2, 'yo', 'MAD')",
      [friendId, viewerId],
    );
    await db.query("insert into friend_requests values ($1, $2, 'accepted')", [viewerId, friendId]);
    await db.query("insert into user_rest_codes (user_id, label) values ($1, 'ASUNTOS PROPIOS')", [friendId]);
    await db.query(
      `insert into schedule_events (id, user_id, day, month, year, label, type)
       values
         ('00000000-0000-0000-0000-000000000073', $1, 5, 12, 2026, 'ASUNTOS PROPIOS', 'duty'),
         ('00000000-0000-0000-0000-000000000074', $1, 6, 12, 2026, 'MAD-BCN', 'duty')`,
      [friendId],
    );

    const { rows } = await db.query(
      "select public.load_friend_schedule(array[$1]::uuid[], 12, 2026) as result",
      [friendId],
    );
    const friendEvents = rows[0].result.users[0].events;

    expect(friendEvents).toHaveLength(2);
    expect(friendEvents.find((event) => event.label === "ASUNTOS PROPIOS").type).toBe("rest");
    expect(friendEvents.find((event) => event.label === "MAD-BCN").type).toBe("duty");
  });
});
