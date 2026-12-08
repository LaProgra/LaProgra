import { JSDOM } from "jsdom";
import { beforeAll, describe, expect, it, vi } from "vitest";

// Las galletas de la lista se pintaban con dos booleanos (`flight`, `city`) y
// todo lo demás caía en el azul de «Escala» con una torre de control: los ocho
// días libres del mes salían como escalas aunque la leyenda dijera «Día libre».
// Además la galleta era una fecha suelta sin decir de qué era.

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "https://app.test/",
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
try {
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
  });
} catch {
  // Solo lectura en algunas versiones de Node.
}
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Element = dom.window.Element;
globalThis.Node = dom.window.Node;
globalThis.SVGElement = dom.window.SVGElement;
globalThis.getComputedStyle = dom.window.getComputedStyle;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// compareView importa scheduleService, que crea el cliente de Supabase al
// cargarse. Se le dan credenciales de mentira: de Supabase no se usa nada aquí.
let buildMarkers;
beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "test-key");
  ({ buildMarkers } = await import("../compareView.jsx"));
});

const grupo = (overrides) => ({
  key: "k",
  date: "2026-12-05",
  dateEnd: "2026-12-05",
  locationType: "airport",
  matches: [{}],
  ...overrides,
});

describe("las galletas dicen de qué son", () => {
  it("cada tipo conserva el suyo, no todos acaban en aeropuerto", () => {
    const markers = buildMarkers([
      grupo({ key: "a", locationType: "airport" }),
      grupo({ key: "b", locationType: "dayoff" }),
      grupo({ key: "c", locationType: "city" }),
      grupo({ key: "d", locationType: "flight" }),
    ]);
    expect(markers.map((marker) => marker.kind)).toEqual([
      "airport",
      "dayoff",
      "city",
      "flight",
    ]);
  });

  it("cuenta cuántas coincidencias hay ese día", () => {
    // Un día con tres coincidencias no puede enseñar lo mismo que uno con una.
    const [una, tres] = buildMarkers([
      grupo({ key: "x", matches: [{}] }),
      grupo({ key: "y", matches: [{}, {}, {}] }),
    ]);
    expect(una.count).toBe(1);
    expect(tres.count).toBe(3);
  });

  it("un día libre sigue siendo un día libre y no se llama escala", () => {
    const [libre] = buildMarkers([grupo({ locationType: "dayoff" })]);
    expect(libre.kind).toBe("dayoff");
  });
});
