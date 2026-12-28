import { JSDOM } from "jsdom";
import { beforeAll, describe, expect, it, vi } from "vitest";

// Las actividades de una amistad, dentro de la vista de Actividades.
//
// Los turnos se mezclan con los propios y se distinguen por el color. No se
// anteponen iniciales al título: en una casilla estrecha, cada carácter cuenta.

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

let React;
let renderToStaticMarkup;
let Slab;
let buildCalendarEvents;
let personPalette;

beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "test-key");
  React = await import("react");
  ({ renderToStaticMarkup } = await import("react-dom/server"));
  ({ Slab } = await import("../calendarView.jsx"));
  ({ buildCalendarEvents } = await import("../matchCalendar.jsx"));
  ({ personPalette } = await import("../../../lib/personPalette.js"));
});

const usuarios = [
  {
    id: "me",
    username: "Tú",
    events: [{ id: "m1", day: 2, label: "MAD-LIS", type: "duty" }],
  },
  {
    id: "f1",
    username: "ana",
    events: [{ id: "a1", day: 2, label: "MAD-BCN", type: "duty" }],
  },
];

// Dentro de cada test: la paleta se carga en `beforeAll`, así que construir
// los eventos al importar el fichero los dejaría sin color.
const eventosDelDia = () =>
  buildCalendarEvents(usuarios, ["me", "f1"], {
    timeZone: "Europe/Madrid",
    colorFor: () => personPalette[1],
  });

const slab = (event) =>
  renderToStaticMarkup(
    React.createElement(Slab, { event, theme: "light", onClick: () => {} }),
  );

describe("el turno del amigo en la rejilla", () => {
  it("mantiene el nombre de la actividad sin anteponer las iniciales", () => {
    const deAna = slab(eventosDelDia()["2"].find((event) => event.id === "a1"));

    expect(deAna).toContain("MAD-BCN");
    expect(deAna).not.toContain("Actividad de @");
    expect(deAna).not.toContain(">an<");
  });

  it("cada turno lleva el color de su dueño", () => {
    const deAna = slab(
      eventosDelDia()["2"].find((event) => event.id === "a1"),
    );
    expect(deAna).toContain(personPalette[1].light);
  });

  it("no coloca en enero como actividad el evento de contexto del 31 de diciembre", () => {
    const agendaDeAna = [
      {
        id: "diciembre-31",
        day: 31,
        month: 12,
        year: 2026,
        startsAt: "2026-12-31T10:00:00Z",
        label: "MAD-BCN",
        type: "duty",
      },
      {
        id: "enero-3",
        day: 3,
        month: 1,
        year: 2027,
        startsAt: "2027-01-03T10:00:00Z",
        label: "MAD-LIS",
        type: "duty",
      },
    ];
    const porDia = buildCalendarEvents(
      [{ ...usuarios[1], events: agendaDeAna }],
      ["f1"],
      {
        timeZone: "Europe/Madrid",
        colorFor: () => personPalette[1],
        visibleMonth: 1,
        visibleYear: 2027,
      },
    );

    expect(Object.keys(porDia)).toEqual(["3"]);
    expect(porDia["3"].map((event) => event.id)).toEqual(["enero-3"]);
  });

  it("solo entran las personas elegidas", () => {
    // Es lo que hace que el selector sirva: el turno de quien no miras no se
    // cuela en la rejilla.
    const soloYo = buildCalendarEvents(usuarios, ["me"], {
      timeZone: "Europe/Madrid",
      colorFor: () => personPalette[1],
    });
    expect(soloYo["2"].map((event) => event.id)).toEqual(["m1"]);
  });
});
