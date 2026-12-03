import airlinesCsv from "../../airlines.csv?raw";
import swtCodesCsv from "../../swt_codes.csv?raw";
import { getAirportCity } from "../lib/airports";
import { getDateInTimeZone, zonedDateTimeToUtc } from "../lib/timeZone";
import { createSwiftairParser } from "./swiftairParser";

// Los datos estáticos los pone el cliente (los CSV van empaquetados); el
// parser en sí es el mismo que usa la Edge Function.
function parseCsvRows(text) {
  return text
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(",").map((cell) => cell.trim()));
}

function buildSwiftairCodeMap(text) {
  const map = new Map();
  parseCsvRows(text)
    .slice(1)
    .forEach(([ident, slab, explanation]) => {
      const code = (ident || "").trim().toUpperCase();
      if (code) map.set(code, { slab: slab || code, explanation: explanation || "" });
    });
  return map;
}

function buildAirlineIataMap(text) {
  return new Map(
    parseCsvRows(text)
      .slice(1)
      .map(([iata, icao]) => [icao.toUpperCase(), iata.toUpperCase()]),
  );
}

const parser = createSwiftairParser({
  swiftairCodesByIdent: buildSwiftairCodeMap(swtCodesCsv),
  airlineIataByIcao: buildAirlineIataMap(airlinesCsv),
  getAirportCity,
  getDateInTimeZone,
  zonedDateTimeToUtc,
});

export const importSwiftairSchedule = parser.importSwiftairSchedule;
