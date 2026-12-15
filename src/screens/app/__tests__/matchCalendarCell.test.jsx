import { JSDOM } from "jsdom";
import { beforeAll, describe, expect, it, vi } from "vitest";

// El modo coincidencias del calendario: la casilla del mes y su barra de 24 h.
// Se prueba el marcado, no los píxeles: lo que importa es que el ancho sea
// proporcional a la duración y que la opacidad diga cuánta gente coincide.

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
let DayMatchBar;
let MatchDayCell;

beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "test-key");
  React = await import("react");
  ({ renderToStaticMarkup } = await import("react-dom/server"));
  ({ DayMatchBar, MatchDayCell } = await import("../matchCalendar.jsx"));
});

const tramo = (overrides) => ({
  key: "k",
  kind: "freetime",
  start: 0,
  end: 720,
  minutes: 720,
  intensity: 1,
  all: true,
  people: [{ id: "me", username: "Tú" }],
  ...overrides,
});

describe("la barra de 24 h", () => {
  it("el ancho del tramo es su duración sobre el día", () => {
    // Medio día son la mitad de la barra.
    const html = renderToStaticMarkup(
      React.createElement(DayMatchBar, {
        segments: [tramo({ start: 0, end: 720, minutes: 720 })],
        onSelect: () => {},
        ariaLabel: "prueba",
      }),
    );
    expect(html).toContain("width:50%");
  });

  it("un rato por la tarde se coloca en su hora", () => {
    // 14:05 son las 845 de 1440: un 58,68 % desde la izquierda.
    const html = renderToStaticMarkup(
      React.createElement(DayMatchBar, {
        segments: [tramo({ start: 845, end: 1440, minutes: 595 })],
        onSelect: () => {},
        ariaLabel: "prueba",
      }),
    );
    expect(html).toContain("left:58.6");
  });

  it("la opacidad sube con la gente que coincide", () => {
    const poca = renderToStaticMarkup(
      React.createElement(DayMatchBar, {
        segments: [tramo({ intensity: 0.5 })],
        onSelect: () => {},
        ariaLabel: "prueba",
      }),
    );
    const mucha = renderToStaticMarkup(
      React.createElement(DayMatchBar, {
        segments: [tramo({ intensity: 1 })],
        onSelect: () => {},
        ariaLabel: "prueba",
      }),
    );
    const opacidad = (html) => Number(html.match(/opacity:([\d.]+)/)?.[1] || 0);
    expect(opacidad(mucha)).toBeGreaterThan(opacidad(poca));
  });

  it("un día sin coincidencias no pinta nada", () => {
    expect(
      renderToStaticMarkup(
        React.createElement(DayMatchBar, {
          segments: [],
          onSelect: () => {},
          ariaLabel: "prueba",
        }),
      ),
    ).toBe("");
  });
});

describe("la casilla del mes", () => {
  const fecha = { day: 2, month: 12, year: 2026 };

  it("un día libre muestra el color, sin texto explicativo", () => {
    const html = renderToStaticMarkup(
      React.createElement(MatchDayCell, {
        date: fecha,
        index: 0,
        segments: [tramo({ kind: "dayoff", end: 1440, minutes: 1440 })],
        onSelect: () => {},
      }),
    );
    expect(html).not.toContain(">Día libre<");
    expect(html).not.toContain(">1 rato<");
  });

  it("un rato libre muestra solo la barra, sin texto ni hora", () => {
    // La hora exacta vive en el detalle del día; la casilla queda limpia.
    const html = renderToStaticMarkup(
      React.createElement(MatchDayCell, {
        date: fecha,
        index: 0,
        segments: [tramo()],
        onSelect: () => {},
      }),
    );
    expect(html).not.toContain(">1 rato<");
    expect(html).not.toContain("00:00");
  });

  it("sin coincidencias la casilla queda limpia", () => {
    const html = renderToStaticMarkup(
      React.createElement(MatchDayCell, {
        date: fecha,
        index: 0,
        segments: [],
        onSelect: () => {},
      }),
    );
    expect(html).not.toContain("rato");
    expect(html).toContain(">2<");
  });
});
