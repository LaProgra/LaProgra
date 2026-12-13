import { JSDOM } from "jsdom";
import { beforeAll, describe, expect, it, vi } from "vitest";

// Las actividades de una amistad, dentro de la vista de Actividades.
//
// El mes tiene que enseñar los turnos del amigo junto a los tuyos, cada uno
// con su color y con una marca de quién es: sin eso, su vuelo y el tuyo se
// leen igual y la comparación no sirve.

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
  it("sabe de quién es", () => {
    const deAna = eventosDelDia()["2"].find((event) => event.id === "a1");
    expect(deAna.ownerName).toBe("ana");
    expect(deAna.ownerIsMe).toBe(false);
  });

  it("los tuyos no llevan marca, los suyos sí", () => {
    // Eres tú por defecto: marcarte a ti mismo en cada casilla sería ruido.
    const delDia = eventosDelDia()["2"];
    const deAna = slab(delDia.find((event) => event.id === "a1"));
    const mio = slab(delDia.find((event) => event.id === "m1"));

    expect(deAna).toContain("Actividad de @ana");
    expect(deAna).toContain(">an<");
    expect(mio).not.toContain("Actividad de @");
  });

  it("cada turno lleva el color de su dueño", () => {
    const deAna = slab(
      eventosDelDia()["2"].find((event) => event.id === "a1"),
    );
    expect(deAna).toContain(personPalette[1].light);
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
