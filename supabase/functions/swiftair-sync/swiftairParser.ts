// GENERADO — no editar a mano.
// Regenerar: npm run build:edge-parser
//
// Deno necesita un módulo ES para importar el .js generado. Los tipos se
// declaran aquí a mano a partir de los JSDoc de la fuente; la implementación
// no se duplica.
export type DateParts = { year: number; month: number; day: number };

export type ParserContext = {
  swiftairCodesByIdent: Map<string, { slab: string; explanation: string }>;
  airlineIataByIcao: Map<string, string>;
  getAirportCity: (iata: string) => string;
  getDateInTimeZone: (timeZone: string, instant: string) => DateParts;
  zonedDateTimeToUtc: (date: DateParts, time: string, timeZone: string) => string | null;
};

export type SwiftairEvent = {
  uid: string;
  day: number;
  month: number;
  year: number;
  startsAt: string | null;
  endsAt: string | null;
  firmaAt: string | null;
  legs: Array<{
    sequence: number;
    flightNumber: string;
    originIata: string;
    destinationIata: string;
    departureAt: string;
    arrivalAt: string;
  }>;
  label: string;
  desc: string;
  type: "duty" | "rest" | "reserve" | "training";
  flightNumber: string;
  originIata: string;
  destinationIata: string;
  situated: boolean;
};

// @ts-ignore — el .js no lleva declaraciones; los tipos de arriba son el contrato
export { createSwiftairParser } from "./swiftairParser.js";
