import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import EmbeddedPostgres from "embedded-postgres";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// El aviso de "la sincronización automática falló" se guarda en la fila de
// swiftair_calendar_sources. Importa que solo el cron pueda escribirlo: si un
// usuario pudiera escribir el error de otro, tendríamos una forma de meter
// texto arbitrario en la pantalla de Ajustes de otra persona.
const PORT = 55_450;

const leer = (name) =>
  readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), "utf8");

const migracion = leer("20261206000000_swiftair_sync_failure.sql");

let pg;
let db;

beforeAll(async () => {
  pg = new EmbeddedPostgres({
    databaseDir: new URL("../../../.laprogra-test-pg-4", import.meta.url).pathname,
    user: "postgres", password: "postgres", port: PORT, persistent: false,
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("test");
  db = new Client({ host: "127.0.0.1", port: PORT, user: "postgres", password: "postgres", database: "test" });
  await db.connect();

  await db.query(`do $$ begin
    if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
    if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
  end $$;`);

  await db.query(`
    create table swiftair_calendar_sources (
      user_id uuid primary key,
      webcal_url text not null,
      created_at timestamptz default now(),
      updated_at timestamptz default now()
    );
  `);

  await db.query(migracion);
}, 120_000);

afterAll(async () => {
  await db?.end();
  await pg?.stop();
});

const ANA = "11111111-1111-1111-1111-111111111111";
const LUIS = "22222222-2222-2222-2222-222222222222";

async function fuente(userId, url = "https://p01.icloud.com/abc") {
  await db.query(
    `insert into swiftair_calendar_sources (user_id, webcal_url) values ($1,$2)
     on conflict (user_id) do update set webcal_url = excluded.webcal_url`,
    [userId, url],
  );
}

describe("aviso de fallo de sincronización", () => {
  it("el cron deja el error y la fecha", async () => {
    await fuente(ANA);
    await db.query("select public.record_swiftair_sync_failure($1, $2)", [ANA, "El enlace ha caducado."]);

    const { rows } = await db.query(
      "select last_sync_error e, last_sync_failed_at f from swiftair_calendar_sources where user_id=$1",
      [ANA],
    );
    expect(rows[0].e).toBe("El enlace ha caducado.");
    expect(rows[0].f).not.toBeNull();
  });

  it("solo afecta a la persona indicada", async () => {
    await fuente(ANA);
    await fuente(LUIS);
    await db.query("select public.record_swiftair_sync_failure($1, 'fallo de Ana')", [ANA]);

    const luis = await db.query("select last_sync_error e from swiftair_calendar_sources where user_id=$1", [LUIS]);
    expect(luis.rows[0].e).toBeNull();
  });

  it("una sincronización correcta limpia el aviso", async () => {
    await fuente(ANA);
    await db.query("select public.record_swiftair_sync_failure($1, 'algo falló')", [ANA]);
    await db.query("select public.clear_swiftair_sync_failure($1)", [ANA]);

    const { rows } = await db.query(
      "select last_sync_error e, last_sync_failed_at f from swiftair_calendar_sources where user_id=$1",
      [ANA],
    );
    expect(rows[0].e).toBeNull();
    expect(rows[0].f).toBeNull();
  });

  it("limpiar sin nada que limpiar no rompe", async () => {
    await fuente(LUIS);
    await expect(db.query("select public.clear_swiftair_sync_failure($1)", [LUIS])).resolves.toBeTruthy();
  });

  it("recorta mensajes absurdamente largos", async () => {
    await fuente(ANA);
    await db.query("select public.record_swiftair_sync_failure($1, $2)", [ANA, "x".repeat(5000)]);

    const { rows } = await db.query(
      "select length(last_sync_error) n from swiftair_calendar_sources where user_id=$1", [ANA],
    );
    // La pantalla de Ajustes no puede recibir un texto sin fin.
    expect(rows[0].n).toBe(300);
  });

  it("un mensaje vacío no deja el aviso en blanco", async () => {
    await fuente(ANA);
    await db.query("select public.record_swiftair_sync_failure($1, '')", [ANA]);

    const { rows } = await db.query(
      "select last_sync_error e from swiftair_calendar_sources where user_id=$1", [ANA],
    );
    expect(rows[0].e).toBe("Error desconocido");
  });

  it("ni anon ni authenticated pueden ejecutar las funciones", async () => {
    for (const rol of ["anon", "authenticated"]) {
      for (const fn of ["record_swiftair_sync_failure(uuid, text)", "clear_swiftair_sync_failure(uuid)"]) {
        const { rows } = await db.query(
          `select has_function_privilege($1, $2, 'execute') permitted`,
          [rol, `public.${fn}`],
        );
        expect(rows[0].permitted).toBe(false);
      }
    }
  });
});
