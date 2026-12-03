import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders as supabaseCorsHeaders } from "npm:@supabase/supabase-js@2/cors";
// Parser compartido, generado desde src/importers/swiftairParser.js con
// `npm run build:edge-parser`. No editar swiftairParser.ts a mano.
import { createSwiftairParser } from "./swiftairParser.ts";
// Mensaje legible y sin rastro del enlace. Mismo módulo que usa el cliente.
import { describeSyncError, redactSyncError } from "../../../src/lib/syncErrors.js";

type DateParts = { year: number; month: number; day: number };

type CalendarEvent = {
  uid: string;
  day: number;
  month: number;
  year: number;
  label: string;
  desc: string;
  startsAt: string | null;
  endsAt: string | null;
  firmaAt: string | null;
  type: "duty" | "rest" | "reserve" | "training";
  flightNumber: string;
  situated: boolean;
};

type IcsProperty = {
  params: Record<string, string>;
  value: string;
};

type CalendarSource = {
  user_id: string;
  webcal_url: string;
};

// Pasado = starts_at <= ahora (incluye lo que está ocurriendo, que Swiftair a
// veces retira del feed en pleno vuelo). Se conserva 90 días y luego se poda
// por edad: el pasado no puede depender del ICS. El presente y el pasado
// reciente quedan congelados entre pasadas.
const RETENTION_DAYS = 90;
const MAX_CALENDAR_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const REST_CODES = new Set([
  "D", "DH", "DT", "L", "LCB", "LN", "LR", "LT", "LTR", "LX", "V",
  "VB", "VL", "VN", "VR", "X", "XX",
]);
const RESERVE_CODES = new Set(["IM", "IMI", "N", "RE", "REI"]);
const TRAINING_CODES = new Set([
  "CM", "CR", "FDM", "FI", "LPC", "MP", "OL", "OPC", "SE", "SI", "SM", "TR",
]);

const appOrigins = (Deno.env.get("APP_ORIGIN") || "*")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

function resolveAllowedOrigin(request: Request) {
  if (appOrigins.includes("*")) return "*";
  const origin = request.headers.get("origin") || "";
  return appOrigins.includes(origin) ? origin : appOrigins[0] || "";
}

function corsHeadersFor(request: Request) {
  return {
    ...supabaseCorsHeaders,
    "Access-Control-Allow-Origin": resolveAllowedOrigin(request),
    Vary: "Origin",
  };
}

function responseJson(body: unknown, status = 200, headers: HeadersInit = supabaseCorsHeaders) {
  return Response.json(body, { status, headers });
}

function getPublishableKey() {
  const keys = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (keys) return JSON.parse(keys).default as string;
  return Deno.env.get("SUPABASE_ANON_KEY") || "";
}

function getSecretKey() {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (keys) return JSON.parse(keys).default as string;
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const admin = createClient(supabaseUrl, getSecretKey(), {
  auth: { autoRefreshToken: false, persistSession: false },
});

// ── Una sola sincronización de cron a la vez ────────────────────────────────
// El lease vive en la base de datos (public.try_scheduled_sync_lease). Hay dos
// caminos y solo uno de ellos pide el lease:
//
//   · pg_cron: el job pide el lease en SQL ANTES de llamar aquí y envía
//     lockId = 48472961. La función lo acepta tal cual. Volver a pedirlo aquí
//     lo anularía (el lease ya está tomado) y el cron se quedaría en 202.
//   · curl / administración: sin lockId, la función pide el lease ella misma
//     para seguir protegida frente a llamadas manuales concurrentes.
const SYNC_LEASE_ID = 48_472_961;
const CRON_LOCK_RETRY_MS = 2000;
const CRON_LOCK_ATTEMPTS = 3;

async function acquireCronLease(lockId?: number) {
  if (lockId === SYNC_LEASE_ID) return { mode: "cron" as const };
  // lockId inválido (p. ej. 0): se tomó el lease pero ya estaba ocupado.
  if (lockId !== undefined) return null;

  for (let attempt = 1; attempt <= CRON_LOCK_ATTEMPTS; attempt += 1) {
    const { data, error } = await admin.rpc("try_scheduled_sync_lease", { lease_seconds: 300 });
    // Si la migración aún no está aplicada (función inexistente) se deja pasar
    // como antes en lugar de romper el cron; el resto de errores se propagan.
    if (error) {
      console.error("No se pudo comprobar el lease del cron", error.message);
      return { mode: "unlocked" as const };
    }
    if (data === true) return { mode: "db" as const };
    if (attempt < CRON_LOCK_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, CRON_LOCK_RETRY_MS));
    }
  }
  return null;
}

async function releaseCronLease() {
  const { error } = await admin.rpc("release_scheduled_sync_lease");
  if (error) console.error("No se pudo liberar el lease del cron", error.message);
}

// Utilidades que no forman parte del parser compartido: las usa la Edge
// Function para leer sus CSV y convertir horas en su propio contexto.
function parseCsvRows(text: string) {
  return text
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(",").map((cell) => cell.trim()));
}

function getTimeZoneOffset(date: Date, timeZone: string) {
  const offset = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "shortOffset",
  })
    .formatToParts(date)
    .find((part) => part.type === "timeZoneName")?.value;
  const match = offset?.match(/(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d{2}))?/);
  if (!match) return 0;

  const sign = match[1] === "+" ? 1 : -1;
  return sign * (Number(match[2]) * 60 + Number(match[3] || 0)) * 60_000;
}

function zonedDateTimeToUtc(date: DateParts, time: string, timeZone: string) {
  const match = time.match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const localTimestamp = Date.UTC(
    date.year,
    date.month - 1,
    date.day,
    Number(match[1]),
    Number(match[2]),
    Number(match[3] || 0),
  );
  let timestamp = localTimestamp - getTimeZoneOffset(new Date(localTimestamp), timeZone);
  timestamp = localTimestamp - getTimeZoneOffset(new Date(timestamp), timeZone);
  return new Date(timestamp).toISOString();
}

function getDateInUtc(instant: string): DateParts {
  const date = new Date(instant);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

// El parser vive en swiftairParser.ts (generado desde el cliente). Aquí solo
// se le pasa lo que en Deno no puede venir de un CSV empaquetado.
let parser: ReturnType<typeof createSwiftairParser> | null = null;

async function loadStaticData() {
  const [airlines, airports, swiftairCodes] = await Promise.all([
    Deno.readTextFile(new URL("./data/airlines.csv", import.meta.url)),
    Deno.readTextFile(new URL("./data/airports.csv", import.meta.url)),
    Deno.readTextFile(new URL("./data/swt_codes.csv", import.meta.url)),
  ]);

  const airlineIataByIcao = new Map(
    parseCsvRows(airlines)
      .slice(1)
      .map(([iata, icao]) => [icao.toUpperCase(), iata.toUpperCase()]),
  );
  const airportCityByIata = new Map<string, string>();
  parseCsvRows(airports)
    .slice(1)
    .forEach(([iata, city]) => {
      const normalizedIata = (iata || "").trim().toUpperCase();
      const normalizedCity = (city || "").trim();
      if (normalizedIata && normalizedCity) {
        airportCityByIata.set(normalizedIata, normalizedCity);
      }
    });
  const swiftairCodesByIdent = new Map<string, { slab: string; explanation: string }>();
  parseCsvRows(swiftairCodes)
    .slice(1)
    .forEach(([ident, slab, explanation]) => {
      const code = (ident || "").trim().toUpperCase();
      if (code) swiftairCodesByIdent.set(code, { slab: slab || code, explanation: explanation || "" });
    });

  return {
    swiftairCodesByIdent,
    airlineIataByIcao,
    getAirportCity: (iata: string) => airportCityByIata.get(String(iata || "").trim().toUpperCase()) || "",
    getDateInTimeZone: (timeZone: string, instant: string) => getDateInUtc(instant),
    zonedDateTimeToUtc,
  };
}

async function getParser() {
  if (!parser) {
    parser = createSwiftairParser(await loadStaticData());
  }
  return parser;
}

async function parseSwiftairCalendar(text: string) {
  return (await getParser()).importSwiftairSchedule(text);
}

// El parser devuelve los eventos agrupados por día; aquí se necesitan sueltos
// para filtrar y serializar.
function flattenScheduleEvents(eventsByDay: Record<string, CalendarEvent[]>): CalendarEvent[] {
  return Object.values(eventsByDay || {}).flat();
}

function eventTimestamp(event: Pick<CalendarEvent, "startsAt" | "year" | "month" | "day">) {
  return event.startsAt
    ? new Date(event.startsAt).getTime()
    : Date.UTC(event.year, event.month - 1, event.day);
}

function filterRecentEvents(events: CalendarEvent[], now: Date) {
  const firstDayOfPreviousMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1);
  return events.filter((event) => eventTimestamp(event) >= firstDayOfPreviousMonth);
}

function buildSchedule(events: CalendarEvent[]) {
  const eventsByDay: Record<string, CalendarEvent[]> = {};
  let period: { month: number; year: number } | null = null;

  events
    .slice()
    .sort((a, b) => eventTimestamp(a) - eventTimestamp(b))
    .forEach((event) => {
      if (!eventsByDay[event.day]) eventsByDay[event.day] = [];
      eventsByDay[event.day].push(event);
      if (!period) period = { month: event.month, year: event.year };
    });

  return { events: eventsByDay, period };
}

function asScheduleRows(userId: string, events: CalendarEvent[]) {
  return events.map((event) => ({
    user_id: userId,
    day: event.day,
    month: event.month,
    year: event.year,
    label: event.label,
    description: event.desc,
    starts_at: event.startsAt,
    ends_at: event.endsAt,
    type: event.type,
    flight_number: event.flightNumber || null,
    situated: event.situated,
    firma_at: event.firmaAt,
  }));
}

function scheduleEventKey(event: Pick<CalendarEvent, "startsAt" | "year" | "month" | "day" | "label" | "flightNumber">) {
  return `${eventTimestamp(event)}|${event.label}|${event.flightNumber}`;
}

function constantTimeEquals(value: string | null, expected: string | undefined) {
  if (!value || !expected || value.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < value.length; index += 1) {
    difference |= value.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

function allowedCalendarHosts() {
  return (Deno.env.get("SWIFTAIR_WEBCAL_ALLOWED_HOSTS") || "icloud.com")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
}

function normalizeCalendarUrl(value: string) {
  const url = new URL(value.trim());
  if (url.protocol === "webcal:" || url.protocol === "webcals:") url.protocol = "https:";
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("El enlace debe ser webcal o HTTPS y no puede incluir credenciales.");
  }
  const hostname = url.hostname.toLowerCase();
  if (!allowedCalendarHosts().some((host) => hostname === host || hostname.endsWith(`.${host}`))) {
    throw new Error("El proveedor del calendario no está autorizado.");
  }
  return url;
}

async function downloadCalendar(rawUrl: string) {
  let url = normalizeCalendarUrl(rawUrl);
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    const response = await fetch(url, {
      redirect: "manual",
      headers: { Accept: "text/calendar, text/plain;q=0.9" },
      signal: AbortSignal.timeout(20_000),
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location || redirect === MAX_REDIRECTS) throw new Error("Demasiadas redirecciones al descargar el calendario.");
      url = normalizeCalendarUrl(new URL(location, url).toString());
      continue;
    }
    // El código viaja en el mensaje para que el cliente pueda distinguir un
    // enlace caducado (401/403) de una caída del servidor (5xx). La URL no
    // se menciona nunca.
    if (!response.ok) {
      throw new Error(`No se ha podido descargar el calendario de Swiftair (HTTP ${response.status}).`);
    }
    const contentLength = Number(response.headers.get("content-length") || 0);
    if (contentLength > MAX_CALENDAR_BYTES) throw new Error("El calendario supera el tamaño permitido.");

    const text = await response.text();
    if (new TextEncoder().encode(text).length > MAX_CALENDAR_BYTES || !text.includes("BEGIN:VCALENDAR")) {
      throw new Error("La respuesta no contiene un calendario ICS válido.");
    }
    return { text, normalizedUrl: url.toString() };
  }
  throw new Error("No se ha podido descargar el calendario de Swiftair.");
}

async function getUserId(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token || !supabaseUrl || !getPublishableKey()) return null;
  const client = createClient(supabaseUrl, getPublishableKey(), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await client.auth.getUser(token);
  return error ? null : data.user?.id || null;
}

// Forma estable para la RPC: mismas claves que usa la huella en SQL.
function toSyncPayload(events: CalendarEvent[]) {
  return events.map((event) => ({
    uid: event.uid || scheduleEventKey(event),
    day: event.day,
    month: event.month,
    year: event.year,
    label: event.label,
    description: event.desc,
    starts_at: event.startsAt,
    ends_at: event.endsAt,
    type: event.type,
    flight_number: event.flightNumber,
    situated: event.situated,
    firma_at: event.firmaAt,
  }));
}

async function syncCalendar(userId: string, rawUrl: string, saveSource: boolean) {
  const { data: knownSource, error: sourceError } = await admin
    .from("swiftair_calendar_sources")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (sourceError) throw sourceError;

  const { text, normalizedUrl } = await downloadCalendar(rawUrl);
  const now = new Date();
  // Dos trampas aquí, y las dos han roto producción:
  //   · parseSwiftairCalendar es async (los CSV se leen con Deno.readTextFile),
  //     así que hace falta el await.
  //   · devuelve { events, period }, no un array: hay que quedarse con .events
  //     antes de filtrar. Un objeto tampoco tiene .filter.
  const parsed = await parseSwiftairCalendar(text);
  const recentEvents = filterRecentEvents(flattenScheduleEvents(parsed.events), now);
  if (!recentEvents.length) throw new Error("No se han encontrado actividades posteriores al primer día del mes anterior.");

  if (saveSource) {
    const { error } = await admin.from("swiftair_calendar_sources").upsert({
      user_id: userId,
      webcal_url: normalizedUrl,
      updated_at: now.toISOString(),
    });
    if (error) throw error;
  }

  // Todo el reemplazo ocurre en una sola RPC: poda del pasado por antigüedad,
  // comparación de huellas (si nada cambió, no escribe) y borrado+inserción del
  // futuro. Solo service_role puede ejecutarla; el userId viene validado por
  // getUserId() contra el JWT (camino interactivo) o del propio cron.
  const { data: syncResult, error: syncError } = await admin
    .rpc("replace_swiftair_events", {
      p_user_id: userId,
      p_events: toSyncPayload(recentEvents),
      p_retention_days: RETENTION_DAYS,
    });
  if (syncError) throw syncError;

  const result = syncResult as { changed: boolean; deleted_expired: number; deleted: number; inserted: number; kept: number };
  return {
    ...buildSchedule(recentEvents),
    syncedEvents: result.inserted,
    changed: result.changed,
    prunedEvents: result.deleted_expired,
  };
}

// Deja constancia del fallo para que la app pueda avisar. El error se limpia
// en cuanto una sincronización sale bien.
async function recordFailure(userId: string, syncError: unknown) {
  const message = redactSyncError(describeSyncError(syncError));
  const { error } = await admin.rpc("record_swiftair_sync_failure", {
    target_user_id: userId,
    failure_message: message,
  });
  // Si ni esto funciona, queda el log: no vale la pena tumbar el cron entero.
  if (error) console.error("No se pudo anotar el fallo de sincronización", { userId, message: error.message });
}

async function clearFailure(userId: string) {
  const { error } = await admin.rpc("clear_swiftair_sync_failure", { target_user_id: userId });
  if (error) console.error("No se pudo limpiar el fallo de sincronización", { userId, message: error.message });
}

async function runCronSync() {
  const { data: sources, error } = await admin
    .from("swiftair_calendar_sources")
    .select("user_id, webcal_url");
  if (error) throw error;

  let syncedSources = 0;
  let changedSources = 0;
  let prunedEvents = 0;
  const failures: string[] = [];
  for (const source of (sources || []) as CalendarSource[]) {
    try {
      const result = await syncCalendar(source.user_id, source.webcal_url, false);
      if (result.changed) changedSources += 1;
      prunedEvents += result.prunedEvents;
      syncedSources += 1;
      await clearFailure(source.user_id);
    } catch (syncError) {
      console.error("No se pudo sincronizar una programación Swiftair", {
        userId: source.user_id,
        message: syncError instanceof Error ? syncError.message : "Error desconocido",
      });
      failures.push(source.user_id);
      await recordFailure(source.user_id, syncError);
    }
  }
  return { syncedSources, changedSources, prunedEvents, failedSources: failures.length };
}

Deno.serve(async (request) => {
  const corsHeaders = corsHeadersFor(request);
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return responseJson({ error: "Método no permitido." }, 405, corsHeaders);

  try {
    const body = await request.json().catch(() => ({})) as { mode?: string; webcalUrl?: string; lockId?: number };
    if (body.mode === "cron") {
      if (!constantTimeEquals(request.headers.get("x-swiftair-cron-secret"), Deno.env.get("SWIFTAIR_CRON_SECRET"))) {
        return responseJson({ error: "No autorizado." }, 401, corsHeaders);
      }
      const lease = await acquireCronLease(body.lockId);
      if (!lease) {
        return responseJson({ skipped: "already_running" }, 202, corsHeaders);
      }
      try {
        return responseJson(await runCronSync(), 200, corsHeaders);
      } finally {
        // Se libera en ambos caminos. Si no, en modo cron el lease aguanta
        // hasta caducar (5 min) y el job pasa a sincronizar cada 5 minutos.
        await releaseCronLease();
      }
    }

    const userId = await getUserId(request);
    if (!userId) return responseJson({ error: "Sesión no válida." }, 401, corsHeaders);
    if (!body.webcalUrl || typeof body.webcalUrl !== "string") {
      return responseJson({ error: "Falta el enlace webcal." }, 400, corsHeaders);
    }
    return responseJson(await syncCalendar(userId, body.webcalUrl, true), 200, corsHeaders);
  } catch (error) {
    console.error("Error al sincronizar Swiftair", error instanceof Error ? error.message : error);
    return responseJson({
      error: error instanceof Error ? error.message : "No se ha podido sincronizar el calendario.",
    }, 502, corsHeaders);
  }
});
