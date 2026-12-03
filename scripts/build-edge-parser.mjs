#!/usr/bin/env node
// Genera la copia del parser para la Edge Function.
//
// Por qué una copia y no un import: Supabase despliega cada función con su
// propia carpeta como raíz, así que un `import ../../../src/...` no existe en
// el despliegue.
//
// Qué se genera:
//   · swiftairParser.js   — copia literal de la fuente (JS con JSDoc)
//   · swiftairParser.ts   — re-export tipado; es el que importa index.ts para
//                           que Deno cargue el .js como módulo ES
//
// Lo que evita que sea duplicación manual:
//   · la fuente es única (src/importers/swiftairParser.js)
//   · este script la regenera
//   · un test compara ambas y falla si alguien edita solo una
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const raiz = fileURLToPath(new URL("..", import.meta.url));
const fuente = `${raiz}src/importers/swiftairParser.js`;
const destinoJs = `${raiz}supabase/functions/swiftair-sync/swiftairParser.js`;
const destinoTs = `${raiz}supabase/functions/swiftair-sync/swiftairParser.ts`;

const cabeceraJs = `// GENERADO — no editar a mano.
// Fuente: src/importers/swiftairParser.js
// Regenerar: npm run build:edge-parser

`;

const cuerpo = readFileSync(fuente, "utf8").replace(/^\/\/ @ts-check\n/, "");
writeFileSync(destinoJs, cabeceraJs + cuerpo, "utf8");

const cabeceraTs = `// GENERADO — no editar a mano.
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

// Se declara la firma real en vez de silenciar el import con @ts-ignore: así
// index.ts se valida contra el tipo de retorno y un cambio de forma (como pasar
// de un array plano a { events, period }) rompe el typecheck.
export const createSwiftairParser: (context: ParserContext) => {
  importSwiftairSchedule(text: string): {
    events: Record<number, SwiftairEvent[]>;
    period: { month: number; year: number } | null;
  };
} = (await import("./swiftairParser.js")).createSwiftairParser;
`;
writeFileSync(destinoTs, cabeceraTs, "utf8");

console.log("Generado swiftairParser.js y swiftairParser.ts");
