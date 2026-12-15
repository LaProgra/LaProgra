import { JSDOM } from "jsdom";
import { beforeAll, describe, expect, it, vi } from "vitest";

// La rejilla que sustituye a la lista de tarjetas: el mes con la barra de cada
// día. Se prueba el marcado porque lo que importa es que los días salgan bien
// colocados y que el día vacío no invente coincidencias.

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "https://app.test/",
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Element = dom.window.Element;
globalThis.Node = dom.window.Node;
globalThis.SVGElement = dom.window.SVGElement;
globalThis.getComputedStyle = dom.window.getComputedStyle;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let React;
let renderToStaticMarkup;
let CoincidenciasDelMes;

beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "test-key");
  React = await import("react");
  ({ renderToStaticMarkup } = await import("react-dom/server"));
  ({ CoincidenciasDelMes } = await import("../coincidenciasDelMes.jsx"));
});

const persona = { id: "me", username: "Tú" };

/* Un grupo como los que produce groupFriendMatches. */
const grupo = (localDate, startAt, endAt, locationType = "freetime") => ({
  key: `${localDate}-${locationType}`,
  date: localDate,
  locationType,
  matches: [
    {
      localDate,
      startedAt: startAt,
      endedAt: endAt,
      locationType,
      participants: [
        persona,
        { id: "f1", username: "pedro" },
      ],
      freeDays: [
        { localDate, startAt, endAt },
      ],
    },
  ],
});

const render = (props) =>
  renderToStaticMarkup(
    React.createElement(CoincidenciasDelMes, {
      year: 2026,
      month: 12,
      monthLabel: "diciembre 2026",
      timeZone: "Europe/Madrid",
      users: [persona, { id: "f1", username: "pedro" }],
      ...props,
    }),
  );

describe("las coincidencias del mes", () => {
  it("diciembre de 2026 se coloca en su rejilla", () => {
    // El 1 de diciembre de 2026 es martes: delante va el lunes 30 de
    // noviembre. Si esto se rompe, todos los días se pintan uno antes y las
    // coincidencias caen en la fecha de al lado.
    const html = render({
      groups: [grupo("2026-12-02", "2026-12-02T00:00:00.000Z", "2026-12-02T13:05:00.000Z")],
    });
    // 1 hueco + 31 días = 32, que se rellenan hasta 35 (5 semanas).
    const casillas = html.split("min-h-[82px]").length - 1;
    expect(casillas).toBe(35);
    // La primera casilla es el 30 de noviembre, que no es del mes.
    const primera = html.split("min-h-[82px]")[1];
    expect(primera).toContain(">30<");
  });

  it("un día con coincidencia muestra la barra sin explicación", () => {
    const html = render({
      groups: [grupo("2026-12-02", "2026-12-02T00:00:00.000Z", "2026-12-02T13:05:00.000Z")],
    });
    expect(html).not.toContain(">1 rato<");
  });

  it("un día libre no muestra explicación dentro de la celda", () => {
    const html = render({
      groups: [grupo("2026-12-05", "2026-12-05T00:00:00.000Z", "2026-12-05T23:00:00.000Z", "dayoff")],
    });
    expect(html).not.toContain(">Día libre<");
  });

  it("sin coincidencias lo dice, en vez de enseñar un mes vacío", () => {
    const html = render({ groups: [] });
    expect(html).toContain("No hemos encontrado coincidencias");
    expect(html).not.toContain("1 rato");
  });

  it("cargando no enseña un mes sin coincidencias", () => {
    // Un «no hay nada» mientras carga es la peor mentira posible: la gente se
    // va antes de que lleguen los datos.
    const html = render({ groups: [], loading: true });
    expect(html).toContain("Cargando coincidencias");
    expect(html).not.toContain("No hemos encontrado coincidencias");
  });

  it("la coincidencia cae en su día, no en el de al lado", () => {
    // El 2 a las 00:00 de Madrid es el 2 en el calendario. Un desfase de zona
    // la habría dejado en el 1.
    const html = render({
      groups: [
        grupo(
          "2026-12-02",
          "2026-12-01T23:00:00.000Z", // 2 dic 00:00 en Madrid
          "2026-12-02T13:05:00.000Z", // 2 dic 14:05 en Madrid
        ),
      ],
    });
    // Casilla 0 = 30 nov, casilla 1 = 1 dic, casilla 2 = 2 dic.
    const casillaDelDos = html.split("min-h-[82px]")[3];
    expect(casillaDelDos).not.toContain(">1 rato<");
  });
});
