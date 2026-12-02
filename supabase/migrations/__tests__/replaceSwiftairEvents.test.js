import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Client } from "pg";
import EmbeddedPostgres from "embedded-postgres";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Postgres real, efímero y sin Docker: el binario lo trae embedded-postgres.
// Se aplica la migración tal cual para que el test valide el SQL que se
// despliega, no una copia.
const PORT = 55_437;
const USER_ID = "00000000-0000-0000-0000-000000000001";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const migrationSql = readFileSync(
  fileURLToPath(new URL("../20261202000000_replace_swiftair_events.sql", import.meta.url)),
  "utf8",
);

const instante = (ms) => new Date(ms).toISOString();
const partes = (ms) => {
  const d = new Date(ms);
  return { day: d.getUTCDate(), month: d.getUTCMonth() + 1, year: d.getUTCFullYear() };
};
const vuelo = (uid, ms, extra = {}) => ({
  uid, ...partes(ms), label: "MAD-BCN", description: "",
  starts_at: instante(ms), ends_at: instante(ms + 2 * HOUR),
  type: "duty", flight_number: "WT101", situated: false, firma_at: null, ...extra,
});
const diaCompleto = (uid, ms) => ({
  uid, ...partes(ms), label: "L    Day Off / Libre", description: "",
  starts_at: null, ends_at: null, type: "rest", flight_number: "", situated: false, firma_at: null,
});

let pg;
let db;

beforeAll(async () => {
  pg = new EmbeddedPostgres({
    databaseDir: new URL("../../../.laprogra-test-pg", import.meta.url).pathname,
    user: "postgres", password: "postgres", port: PORT, persistent: false,
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("test");
  db = new Client({ host: "127.0.0.1", port: PORT, user: "postgres", password: "postgres", database: "test" });
  await db.connect();
  await db.query(`do $$ begin
    if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
    if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
    if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
  end $$;`);
  await db.query(`
    create table schedule_events(
      id uuid primary key default gen_random_uuid(), user_id uuid, day int, month int, year int,
      label text, description text, starts_at timestamptz, ends_at timestamptz, type text,
      flight_number text, situated boolean, firma_at timestamptz, created_at timestamptz default now());
    create table swiftair_synced_events(
      schedule_event_id uuid primary key references schedule_events(id) on delete cascade,
      user_id uuid, uid text, starts_at timestamptz, day int, month int, year int);
  `);
  await db.query(migrationSql);
}, 120_000);

afterAll(async () => {
  await db?.end();
  await pg?.stop();
});

beforeEach(async () => {
  await db.query("delete from swiftair_synced_events; delete from schedule_events;");
});

const sincronizar = async (eventos, retencion = 90) =>
  (await db.query("select public.replace_swiftair_events($1::uuid, $2::jsonb, $3) as r",
    [USER_ID, JSON.stringify(eventos), retencion])).rows[0].r;

const uids = async () =>
  (await db.query("select uid from swiftair_synced_events order by uid")).rows.map((r) => r.uid);

const ahora = () => Date.now();

describe("replace_swiftair_events", () => {
  it("importa el futuro y no repite escrituras si el feed no cambia", async () => {
    const eventos = [vuelo("a", ahora() + 2 * HOUR), vuelo("b", ahora() + 3 * DAY)];

    expect(await sincronizar(eventos)).toMatchObject({ changed: true, inserted: 2 });
    expect(await sincronizar(eventos)).toMatchObject({ changed: false, inserted: 0, deleted: 0 });
    expect(await sincronizar([...eventos].reverse())).toMatchObject({ changed: false });
    expect(await uids()).toEqual(["a", "b"]);
  });

  it("reemplaza una reprogramación sin duplicar el vuelo", async () => {
    await sincronizar([vuelo("a", ahora() + 2 * HOUR)]);
    await sincronizar([vuelo("a", ahora() + 5 * HOUR)]);

    const filas = (await db.query(
      "select e.starts_at from schedule_events e join swiftair_synced_events s on s.schedule_event_id = e.id",
    )).rows;
    expect(filas).toHaveLength(1);
  });

  it("no toca ni duplica un evento que ya está ocurriendo", async () => {
    const inicio = ahora() + 2 * HOUR;
    await sincronizar([vuelo("en-curso", inicio)]);

    // Simula que han pasado horas: el evento ya empezó (y sigue en curso).
    const empezado = ahora() - 10 * HOUR;
    await db.query(
      "update schedule_events set starts_at = $1, ends_at = $2 where id in (select schedule_event_id from swiftair_synced_events where uid = 'en-curso')",
      [instante(empezado), instante(ahora() + 2 * HOUR)],
    );
    await db.query("update swiftair_synced_events set starts_at = $1 where uid = 'en-curso'", [instante(empezado)]);

    // El feed lo retira, lo reenvía con otra hora y lo repite: nada cambia.
    expect(await sincronizar([])).toMatchObject({ changed: false });
    expect(await sincronizar([vuelo("en-curso", ahora() + 30 * HOUR)])).toMatchObject({ changed: false });
    expect(await sincronizar([vuelo("en-curso", ahora() + 30 * HOUR), vuelo("en-curso", ahora() + 40 * HOUR)]))
      .toMatchObject({ changed: false });

    expect(await uids()).toEqual(["en-curso"]);
    const hora = (await db.query(
      "select e.starts_at from schedule_events e join swiftair_synced_events s on s.schedule_event_id = e.id",
    )).rows[0].starts_at.toISOString();
    expect(hora).toBe(instante(empezado));
  });

  it("ordena los eventos de día completo por su fecha", async () => {
    const manana = ahora() + DAY;
    await sincronizar([diaCompleto("libre", manana)]);
    expect(await sincronizar([diaCompleto("libre", manana)])).toMatchObject({ changed: false });

    // Mover el día libre a otra fecha sí es un cambio.
    expect(await sincronizar([diaCompleto("libre", ahora() + 3 * DAY)]))
      .toMatchObject({ changed: true, inserted: 1 });
    expect(await uids()).toEqual(["libre"]);
  });

  it("poda solo el pasado más antiguo que la retención", async () => {
    const pasadoReciente = ahora() - 10 * DAY;
    const pasadoAntiguo = ahora() - 100 * DAY;

    for (const [uid, ms] of [["reciente", pasadoReciente], ["antiguo", pasadoAntiguo]]) {
      await db.query(
        `with fila as (
           insert into schedule_events (user_id, day, month, year, label, starts_at, ends_at)
           values ($1, $2, $3, $4, 'VIEJO', $5, $6) returning id
         )
         insert into swiftair_synced_events (schedule_event_id, user_id, uid, starts_at, day, month, year)
         select id, $1, $7, $5, $2, $3, $4 from fila`,
        [USER_ID, ...Object.values(partes(ms)), instante(ms), instante(ms + 2 * HOUR), uid],
      );
    }

    expect(await sincronizar([])).toMatchObject({ changed: false, deleted_expired: 1 });
    expect(await uids()).toEqual(["reciente"]);
  });

  it("no deja referencias huérfanas", async () => {
    await sincronizar([vuelo("a", ahora() + HOUR)]);
    await sincronizar([vuelo("b", ahora() + 2 * HOUR)]);
    const huerfanas = (await db.query(
      `select count(*)::int n from swiftair_synced_events s
       left join schedule_events e on e.id = s.schedule_event_id where e.id is null`,
    )).rows[0].n;
    expect(huerfanas).toBe(0);
  });
});
