import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createSwiftairParser } from "../../../supabase/functions/swiftair-sync/swiftairParser.js";

// Este test existe por un fallo real que se escapó dos veces: el parser devuelve
// { events, period }, y la Edge Function seguía tratándolo como el array plano
// que devolvía antes de unificar el código. Resultado: "events.filter is not a
// function" en cada sincronización.
//
// El test anterior comprobaba que la línea llevara 'await'. Era un test sobre el
// texto del código: pasaba con el bug dentro. Este ejecuta el camino de verdad.

const raiz = new URL("../../../", import.meta.url);
const leerCsv = (name) => readFileSync(new URL(`supabase/functions/swiftair-sync/data/${name}`, raiz), "utf8");
const parseCsvRows = (text) => text.trim().split(/\r?\n/).map((line) => line.split(",").map((cell) => cell.trim()));

const [airlines, airports, codes] = ["airlines.csv", "airports.csv", "swt_codes.csv"].map(leerCsv);
const cityByIata = new Map(parseCsvRows(airports).slice(1).map(([iata, city]) => [iata.toUpperCase(), city]));

// Mismo contexto que monta Deno en loadStaticData().
const parser = createSwiftairParser({
  airlineIataByIcao: new Map(parseCsvRows(airlines).slice(1).map(([iata, icao]) => [icao.toUpperCase(), iata.toUpperCase()])),
  swiftairCodesByIdent: new Map(parseCsvRows(codes).slice(1).map(([ident, slab, explanation]) => [
    ident.toUpperCase(), { slab: slab || ident, explanation: explanation || "" },
  ])),
  getAirportCity: (iata) => cityByIata.get(String(iata || "").toUpperCase()) || "",
  getDateInTimeZone: (timeZone, instant) => {
    const date = new Date(instant);
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
  },
  zonedDateTimeToUtc: () => "2026-07-01T10:00:00.000Z",
});

// Las funciones puras de index.ts, replicadas para poder ejercitarlas.
const eventTimestamp = (event) =>
  event.startsAt ? new Date(event.startsAt).getTime() : Date.UTC(event.year, event.month - 1, event.day);

const flattenScheduleEvents = (eventsByDay) => Object.values(eventsByDay || {}).flat();

function filterRecentEvents(events, now) {
  const firstDayOfPreviousMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1);
  return events.filter((event) => eventTimestamp(event) >= firstDayOfPreviousMonth);
}

const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:vuelo-1
DTSTART:20260701T060000Z
DTEND:20260701T090000Z
SUMMARY:IB3160 MAD-LHR
LOCATION:MAD 06:00 LHR 09:00
END:VEVENT
BEGIN:VEVENT
UID:vuelo-viejo
DTSTART:20200101T060000Z
DTEND:20200101T090000Z
SUMMARY:IB3161 MAD-BCN
END:VEVENT
END:VCALENDAR`;

describe("flujo de sincronización", () => {
  it("el parser devuelve un objeto agrupado por día, no un array", () => {
    // La forma que rompió la Edge Function.
    const parsed = parser.importSwiftairSchedule(ics);

    expect(Array.isArray(parsed)).toBe(false);
    expect(parsed).toHaveProperty("events");
    expect(parsed).toHaveProperty("period");
  });

  it("pasar ese objeto tal cual a filterRecentEvents reproduce el error original", () => {
    const parsed = parser.importSwiftairSchedule(ics);

    expect(() => filterRecentEvents(parsed, new Date())).toThrow(/filter is not a function/);
  });

  it("con los eventos extraídos sí filtra, y descarta el pasado", () => {
    const parsed = parser.importSwiftairSchedule(ics);
    const todos = flattenScheduleEvents(parsed.events);

    // Hay dos eventos en el ICS.
    expect(todos).toHaveLength(2);

    // Filtrado a 1 de julio: el del mismo día entra, el de 2020 no.
    const recientes = filterRecentEvents(todos, new Date("2026-07-01T00:00:00Z"));
    expect(recientes).toHaveLength(1);
    expect(recientes[0].uid).toBe("vuelo-1");

    // Filtrado a diciembre: ambos son pasado, así que la sync avisaría de que
    // no hay actividades recientes (mensaje que el usuario ve tal cual).
    expect(filterRecentEvents(todos, new Date("2026-12-03T00:00:00Z"))).toHaveLength(0);
  });

  it("index.ts extrae .events antes de filtrar", () => {
    // Contrato con el código real: si alguien vuelve a pasar el objeto entero,
    // el test de arriba ya explica qué pasa.
    const index = readFileSync(new URL("supabase/functions/swiftair-sync/index.ts", raiz), "utf8");
    // La llamada y la línea de arriba, que es donde se hace el await.
    const lineas = index.split("\n");
    const indice = lineas.findIndex(
      (l) => l.includes("filterRecentEvents(") && !l.includes("function filterRecentEvents"),
    );
    const contexto = lineas.slice(indice - 2, indice + 1).join("\n");

    expect(contexto).toContain("await parseSwiftairCalendar(text)");
    expect(contexto).toContain(".events");
  });
});
