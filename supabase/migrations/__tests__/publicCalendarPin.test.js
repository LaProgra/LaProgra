import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import EmbeddedPostgres from "embedded-postgres";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// La migración del PIN se prueba sobre un Postgres real porque casi todo lo
// que hace es SQL: hash con sal y pepper, conteo de intentos y permisos.
// Un mock no diría nada útil de nada de esto.
const PORT = 55_439;

const leer = (name) =>
  readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), "utf8");

const migracion = leer("20261205000000_public_calendar_pin.sql");
const reparacionSearchPath = leer("20261212000000_fix_public_calendar_pin_extension_search_path.sql");

let pg;
let db;
let authUserId = "";

beforeAll(async () => {
  pg = new EmbeddedPostgres({
    databaseDir: new URL("../../../.laprogra-test-pg-3", import.meta.url).pathname,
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

  // Supabase expone pgcrypto desde `extensions`; reproducimos ese search_path
  // para detectar RPC SECURITY DEFINER que solo busquen en `public`.
  await db.query("create schema if not exists extensions");
  await db.query("create extension if not exists pgcrypto with schema extensions");
  await db.query("set search_path = public, extensions");

  // Lo mínimo que la migración necesita encontrar.
  await db.query(`
    create table profiles (
      id uuid primary key default gen_random_uuid(),
      username text unique,
      base text,
      base_city text,
      display_time_zone text default 'base',
      include_manual_events_in_pdf boolean default true,
      show_rest_day_events boolean default false,
      public_calendar_enabled boolean default false,
      public_calendar_pin_hash text
    );
    create table schedule_events (
      id uuid primary key default gen_random_uuid(),
      user_id uuid,
      day int, month int, year int,
      label text, description text,
      starts_at timestamptz, ends_at timestamptz,
      type text, flight_number text, situated boolean,
      firma_at timestamptz,
      source text default 'imported', visibility text default 'private'
    );
  `);

  // auth.uid() no existe fuera de Supabase; se simula para poder cambiar de
  // usuario entre llamadas.
  await db.query("create schema if not exists auth");
  await db.query(
    "create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$",
  );

  await db.query(migracion);
  // La migración ya aplicada en producción fijaba solo `public`. Simular ese
  // estado antiguo y aplicar la reparación incremental.
  await db.query("alter function public.set_public_calendar_pin(text) set search_path = public");
  await db.query("alter function public.verify_public_calendar_pin(text, text, text) set search_path = public");
  await db.query(reparacionSearchPath);
}, 120_000);

afterAll(async () => {
  await db?.end();
  await pg?.stop();
});

async function asUser(userId) {
  authUserId = userId;
  await db.query("select set_config('test.uid', $1, false)", [userId]);
}

async function nuevaCuenta(username, pin) {
  const { rows } = await db.query(
    "insert into profiles (username, base, public_calendar_enabled) values ($1,'MAD',true) returning id",
    [username],
  );
  const id = rows[0].id;
  await asUser(id);
  await db.query("select public.set_public_calendar_pin($1)", [pin]);
  return id;
}

const PIN = "12345678";

describe("PIN del calendario público", () => {
  it("guarda sal y hash, nunca el PIN en claro", async () => {
    const id = await nuevaCuenta("beatriz", PIN);
    const { rows } = await db.query(
      "select public_calendar_pin_hash h, public_calendar_pin_salt s from profiles where id=$1",
      [id],
    );

    expect(rows[0].h).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0].s).toMatch(/^[0-9a-f]{32}$/);
    expect(rows[0].h).not.toContain(PIN);
    // No es el SHA-256 pelado del PIN: si lo fuera, una tabla precalculada
    // abriría la cuenta sin tocar la base.
    const sinSal = (await db.query("select encode(digest($1,'sha256'),'hex') h", [PIN])).rows[0].h;
    expect(rows[0].h).not.toBe(sinSal);
  });

  it("dos usuarios con el mismo PIN tienen hashes distintos (la sal hace su trabajo)", async () => {
    const a = await nuevaCuenta("carlos", PIN);
    const b = await nuevaCuenta("diana", PIN);
    const { rows } = await db.query(
      "select id, public_calendar_pin_hash h from profiles where id = any($1::uuid[]) order by username",
      [[a, b]],
    );

    expect(rows[0].h).not.toBe(rows[1].h);
  });

  it("acepta el PIN correcto y devuelve los eventos visibles", async () => {
    const id = await nuevaCuenta("elena", PIN);
    await db.query(
      `insert into schedule_events (user_id, day, month, year, label, source, visibility)
       values ($1, 4, 9, 2026, 'MAD-BER', 'imported', 'private'),
              ($1, 5, 9, 2026, 'MAD-LHR', 'manual', 'public'),
              ($1, 6, 9, 2026, 'MAD-CDG', 'manual', 'private')`,
      [id],
    );

    const { rows } = await db.query(
      "select public.verify_public_calendar_pin('elena', $1, '1.1.1.1') r",
      [PIN],
    );
    const resultado = rows[0].r;

    expect(resultado.ok).toBe(true);
    // El manual privado no sale; el manual público sí.
    expect(resultado.data.events.map((e) => e.label).sort()).toEqual(["MAD-BER", "MAD-LHR"]);
    expect(resultado.data.profile.username).toBe("elena");
  });

  it("rechaza un PIN incorrecto sin decir si el usuario existe", async () => {
    await nuevaCuenta("francisco", PIN);

    const malo = (await db.query(
      "select public.verify_public_calendar_pin('francisco', '99999999', '2.2.2.2') r",
    )).rows[0].r;
    const inexistente = (await db.query(
      "select public.verify_public_calendar_pin('nadie', $1, '2.2.2.2') r",
      [PIN],
    )).rows[0].r;

    // Exactamente la misma respuesta: no se puede usar para enumerar usuarios.
    expect(malo).toEqual(inexistente);
    expect(malo).toEqual({ ok: false, reason: "generic" });
  });

  it("corta a los 5 intentos fallidos y se recupera pasado el tiempo", async () => {
    await nuevaCuenta("gema", PIN);
    const ip = "3.3.3.3";

    for (let intento = 1; intento <= 5; intento += 1) {
      await db
        .query("select public.verify_public_calendar_pin('gema', '00000000', $1)", [ip])
        .catch(() => {});
    }

    // La sexta ya no comprueba el PIN: aunque sea el bueno, no pasa.
    const bloqueado = (await db.query(
      "select public.verify_public_calendar_pin('gema', $1, $2) r",
      [PIN, ip],
    )).rows[0].r;
    expect(bloqueado).toEqual({ ok: false, reason: "demasiados_intentos" });

    // Los intentos se están contando de verdad (esto era lo que fallaba antes:
    // el raise deshacía el INSERT y el contador se quedaba a cero).
    const contador = await db.query(
      "select attempts from public_calendar_attempts where ip=$1", [ip],
    );
    expect(contador.rows[0].attempts).toBe(5);

    // Otra IP no está bloqueada.
    const otraIp = await db.query("select public.verify_public_calendar_pin('gema', $1, '4.4.4.4') r", [PIN]);
    expect(otraIp.rows[0].r.ok).toBe(true);

    // Pasada la ventana, la misma IP vuelve a poder.
    await db.query(
      "update public_calendar_attempts set window_started_at = now() - interval '16 minutes' where ip=$1",
      [ip],
    );
    const pasado = await db.query("select public.verify_public_calendar_pin('gema', $1, $2) r", [PIN, ip]);
    expect(pasado.rows[0].r.ok).toBe(true);
  });

  it("un acierto limpia los intentos fallidos previos", async () => {
    await nuevaCuenta("hugo", PIN);
    const ip = "5.5.5.5";
    for (let intento = 0; intento < 3; intento += 1) {
      await db
        .query("select public.verify_public_calendar_pin('hugo', '00000000', $1)", [ip])
        .catch(() => {});
    }
    await db.query("select public.verify_public_calendar_pin('hugo', $1, $2)", [PIN, ip]);

    const { rows } = await db.query("select count(*)::int n from public_calendar_attempts where ip=$1", [ip]);
    expect(rows[0].n).toBe(0);
  });

  it("el calendario desactivado no se abre ni con el PIN bueno", async () => {
    const id = await nuevaCuenta("irene", PIN);
    await db.query("update profiles set public_calendar_enabled=false where id=$1", [id]);

    const resultado = (await db.query(
      "select public.verify_public_calendar_pin('irene', $1, '6.6.6.6') r", [PIN],
    )).rows[0].r;
    expect(resultado).toEqual({ ok: false, reason: "generic" });
  });

  it("rechaza PINes que no son 8 dígitos", async () => {
    const id = await nuevaCuenta("jaime", PIN);
    await asUser(id);

    await expect(db.query("select public.set_public_calendar_pin('1234')")).rejects.toThrow(/pin_invalido/);
    await expect(db.query("select public.set_public_calendar_pin('1234567a')")).rejects.toThrow(/pin_invalido/);

    const resultado = (await db.query(
      "select public.verify_public_calendar_pin('jaime', '1234', '7.7.7.7') r",
    )).rows[0].r;
    expect(resultado).toEqual({ ok: false, reason: "pin_invalido" });
  });

  it("el cliente no puede leer ni el hash, ni la sal, ni el pepper", async () => {
    // Aunque alguien pida estas columnas con la clave publicable, RLS las
    // deja fuera. Aquí se comprueba lo que sí es comprobable sin Supabase:
    // que las tablas no tengan grants para `anon`.
    for (const tabla of ["app_secrets", "public_calendar_attempts"]) {
      const { rows } = await db.query(
        `select count(*)::int n from information_schema.role_table_grants
         where table_name=$1 and grantee='anon'`,
        [tabla],
      );
      expect(rows[0].n).toBe(0);
    }
  });

  it("la columna has_public_calendar_pin refleja el estado sin exponer el hash", async () => {
    const id = await nuevaCuenta("lucia", PIN);
    const conPin = await db.query("select has_public_calendar_pin p from profiles where id=$1", [id]);
    expect(conPin.rows[0].p).toBe(true);

    await asUser(id);
    await db.query("select public.clear_public_calendar_pin()");
    const sinPin = await db.query(
      "select has_public_calendar_pin p, public_calendar_pin_hash h, public_calendar_enabled e from profiles where id=$1",
      [id],
    );
    expect(sinPin.rows[0].p).toBe(false);
    expect(sinPin.rows[0].h).toBeNull();
    expect(sinPin.rows[0].e).toBe(false);
  });
});
