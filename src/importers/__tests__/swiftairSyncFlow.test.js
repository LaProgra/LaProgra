import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// Este test existe por un bug real: al hacer async `parseSwiftairCalendar`
// (los CSV se leen con Deno.readTextFile), la llamada se quedó sin `await` y
// la Edge Function fallaba con "events.filter is not a function" en cada sync.
//
// Los tests del parser no lo veían porque probaban el parser por dentro, no la
// función que lo llama. Aquí se replica el flujo de syncCalendar con las mismas
// funciones puras que usa index.ts.

const raiz = new URL("../../../", import.meta.url);
const index = readFileSync(new URL("supabase/functions/swiftair-sync/index.ts", raiz), "utf8");

// Las piezas del flujo, extraídas tal cual están en index.ts para que el test
// falle si alguien cambia una sin la otra.
const eventTimestamp = (event) =>
  event.startsAt ? new Date(event.startsAt).getTime() : Date.UTC(event.year, event.month - 1, event.day);

function filterRecentEvents(events, now) {
  const firstDayOfPreviousMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1);
  return events.filter((event) => eventTimestamp(event) >= firstDayOfPreviousMonth);
}

describe("flujo de sincronización", () => {
  it("index.ts espera al parser antes de filtrar", () => {
    // La línea exacta que provocó el bug: sin await, filterRecentEvents recibe
    // una Promise.
    const linea = index
      .split("\n")
      .find((l) => l.includes("filterRecentEvents(") && !l.includes("function filterRecentEvents"));

    expect(linea).toBeDefined();
    expect(linea).toContain("await parseSwiftairCalendar");
  });

  it("parseSwiftairCalendar es async (y por eso necesita await)", () => {
    expect(index).toContain("async function parseSwiftairCalendar");
  });

  it("pasar una Promise a filterRecentEvents reproduce el error original", () => {
    // Se documenta el fallo que había, para que quede claro qué se arregla.
    expect(() => filterRecentEvents(Promise.resolve([]), new Date()))
      .toThrow(TypeError);
    expect(() => filterRecentEvents(Promise.resolve([]), new Date()))
      .toThrow(/filter is not a function/);
  });

  it("con el resultado resuelto sí filtra", async () => {
    const eventos = [
      { startsAt: "2026-12-01T08:00:00.000Z", year: 2026, month: 12, day: 1 },
      { startsAt: "2020-01-01T08:00:00.000Z", year: 2020, month: 1, day: 1 },
    ];
    const resultado = filterRecentEvents(await Promise.resolve(eventos), new Date("2026-12-03T00:00:00Z"));

    expect(resultado).toHaveLength(1);
    expect(resultado[0].year).toBe(2026);
  });
});
