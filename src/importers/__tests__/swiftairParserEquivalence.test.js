import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { importSwiftairSchedule } from "../swiftairScheduleImporter";
import { createSwiftairParser } from "../../../supabase/functions/swiftair-sync/swiftairParser.js";
import basico from "./fixtures/calendario-basico.ics?raw";
import bertas from "./fixtures/calendario-bertas.ics?raw";

// La copia de la Edge Function debe comportarse EXACTAMENTE igual que la del
// cliente. Aquí se monta el contexto como lo hace la función (su CSV de
// datos/) y se comparan los resultados.

const raiz = new URL("../../../", import.meta.url);
const leerCsv = (name) => readFileSync(new URL(`supabase/functions/swiftair-sync/data/${name}`, raiz), "utf8");

function parseCsvRows(text) {
  return text.trim().split(/\r?\n/).map((line) => line.split(",").map((cell) => cell.trim()));
}

const [airlines, airports, codes] = ["airlines.csv", "airports.csv", "swt_codes.csv"].map(leerCsv);
const cityByIata = new Map(parseCsvRows(airports).slice(1).map(([iata, city]) => [iata.toUpperCase(), city]));

const parserEdge = createSwiftairParser({
  airlineIataByIcao: new Map(parseCsvRows(airlines).slice(1).map(([iata, icao]) => [icao.toUpperCase(), iata.toUpperCase()])),
  swiftairCodesByIdent: new Map(
    parseCsvRows(codes).slice(1).map(([ident, slab, explanation]) => [
      ident.toUpperCase(),
      { slab: slab || ident, explanation: explanation || "" },
    ]),
  ),
  getAirportCity: (iata) => cityByIata.get(String(iata || "").toUpperCase()) || "",
  getDateInTimeZone: (timeZone, instant) => {
    const date = new Date(instant);
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
  },
  zonedDateTimeToUtc: (date, time, timeZone) => {
    const match = time.match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (!match) return null;
    const offset = (timestamp) => {
      const zone = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "shortOffset" })
        .formatToParts(new Date(timestamp))
        .find((part) => part.type === "timeZoneName")?.value;
      const found = zone?.match(/(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d{2}))?/);
      if (!found) return 0;
      return (found[1] === "+" ? 1 : -1) * (Number(found[2]) * 60 + Number(found[3] || 0)) * 60_000;
    };
    const local = Date.UTC(date.year, date.month - 1, date.day, Number(match[1]), Number(match[2]), Number(match[3] || 0));
    let timestamp = local - offset(local);
    timestamp = local - offset(timestamp);
    return new Date(timestamp).toISOString();
  },
});

const normaliza = (parsed) => {
  const events = {};
  Object.entries(parsed.events).forEach(([day, list]) => {
    events[day] = [...list].sort((a, b) => String(a.uid).localeCompare(String(b.uid)));
  });
  return { events, period: parsed.period };
};

const calendarioConReservaPosicionamientoInterna = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:RESERVA-POSICIONAMIENTO
SUMMARY:N. Positioning (Pending to be issued)
DESCRIPTION:Positioning (Pending to be issued) - N.\\nFull day\\nLocation: MAD
DTSTART;TZID=Europe/Madrid:20270106T010000
DTEND;TZID=Europe/Madrid:20270106T010000
LOCATION:(0000Z-0000Z) MAD
END:VEVENT
BEGIN:VEVENT
UID:VUELO-UTIL
SUMMARY:7772 MAH-PMI
DESCRIPTION:7772 - MAH (1015) - PMI (1055)
DTSTART;TZID=Europe/Madrid:20270106T111500
DTEND;TZID=Europe/Madrid:20270106T115500
LOCATION:(1015Z-1055Z) MAH
END:VEVENT
END:VCALENDAR`;

describe("parser del cliente y copia generada", () => {
  it("dan el mismo resultado con el calendario básico", () => {
    expect(normaliza(parserEdge.importSwiftairSchedule(basico)))
      .toEqual(normaliza(importSwiftairSchedule(basico)));
  });

  it("dan el mismo resultado con varios meses", () => {
    expect(normaliza(parserEdge.importSwiftairSchedule(bertas)))
      .toEqual(normaliza(importSwiftairSchedule(bertas)));
  });

  it("descarta la reserva de posicionamiento interna N y mantiene el vuelo útil", () => {
    const cliente = importSwiftairSchedule(
      calendarioConReservaPosicionamientoInterna,
    );
    const edge = parserEdge.importSwiftairSchedule(
      calendarioConReservaPosicionamientoInterna,
    );

    expect(normaliza(edge)).toEqual(normaliza(cliente));
    const events = Object.values(cliente.events).flat();
    expect(events.map((event) => event.uid)).toEqual(["VUELO-UTIL"]);
    expect(cliente.period).toEqual({ month: 1, year: 2027 });
  });

  it("la copia lee las dos variantes de hora de firma", () => {
    // El bug que motivó unificar: la EF solo aceptaba "Reporting time" y el
    // feed usa también "Debriefing time".
    const events = Object.values(parserEdge.importSwiftairSchedule(basico).events).flat();
    expect(events.filter((event) => event.firmaAt).length).toBeGreaterThan(0);
  });
});
