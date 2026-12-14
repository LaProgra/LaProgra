import { JSDOM } from "jsdom";
import { beforeAll, describe, expect, it, vi } from "vitest";

// Los tres umbrales del calendario:
//   sin amistades  -> no hay conmutador Actividades/Coincidencias
//   una amistad    -> aparece el conmutador, sin selector (no hay nada que elegir)
//   dos o más      -> aparece además el selector de a quién mirar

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
let CalendarView;
let FriendPicker;

beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "test-key");
  React = await import("react");
  ({ renderToStaticMarkup } = await import("react-dom/server"));
  ({ CalendarView } = await import("../calendarView.jsx"));
  ({ FriendPicker } = await import("../friendPicker.jsx"));
});

const amistades = [
  { id: "f1", username: "ana", base: "MAD" },
  { id: "f2", username: "luis", base: "BCN" },
  { id: "f3", username: "marta", base: "LIS" },
];

const calendario = (props = {}) =>
  renderToStaticMarkup(
    React.createElement(CalendarView, {
      theme: "light",
      profile: { base: "MAD", username: "yo" },
      schedule: { events: {}, period: { month: 12, year: 2026 } },
      timeZone: "Europe/Madrid",
      timeZonePreference: "base",
      onPeriodChange: () => {},
      onToggleSlabTimes: () => {},
      onOpenSettings: () => {},
      onOpenSummary: () => {},
      onLogout: () => {},
      onAddManualEvent: () => {},
      onToggleMatches: () => {},
      ...props,
    }),
  );

describe("el conmutador aparece cuando hay a quién mirar", () => {
  it("sin amistades no se ofrece comparar", () => {
    // Ofrecer «Coincidencias» sin nadie con quien coincidir es una puerta
    // cerrada: se esconde hasta que llegue la primera amistad.
    const html = calendario({ friends: [] });
    // Ni «Coincidencias» ni «Actividades»: sin amistades no hay conmutador,
    // solo el calendario de siempre.
    expect(html).not.toContain("Coincidencias");
    expect(html).not.toContain("Actividades");
  });

  it("con una amistad aparece el conmutador", () => {
    const html = calendario({ friends: [amistades[0]], friendIds: ["f1"] });
    expect(html).toContain("Coincidencias");
  });

  it("con una sola amistad no hay selector: no hay nada que elegir", () => {
    const html = renderToStaticMarkup(
      React.createElement(FriendPicker, {
        friends: [amistades[0]],
        selectedIds: ["f1"],
        onChange: () => {},
      }),
    );
    expect(html).toBe("");
  });

  it("con dos amistades sí hay selector", () => {
    const html = renderToStaticMarkup(
      React.createElement(FriendPicker, {
        friends: amistades.slice(0, 2),
        selectedIds: [],
        onChange: () => {},
      }),
    );
    expect(html).toContain("Todos tus amigos");
    expect(html).toContain("Viendo");
  });
});

describe("los descansos de amistades siguen la preferencia de quien mira", () => {
  const renderDescanso = (showRestDayEvents) =>
    calendario({
      friends: [amistades[0]],
      friendIds: ["f1"],
      matchUsers: [
        {
          ...amistades[0],
          events: [
            {
              id: "descanso-ana",
              day: 10,
              month: 12,
              year: 2026,
              label: "DESCANSO-ANA",
              type: "rest",
            },
          ],
        },
      ],
      showRestDayEvents,
    });

  it("oculta los descansos de amistades si la preferencia está apagada", () => {
    expect(renderDescanso(false)).not.toContain("DESCANSO-ANA");
  });

  it("muestra los descansos de amistades si la preferencia está encendida", () => {
    expect(renderDescanso(true)).toContain("DESCANSO-ANA");
  });
});

describe("el selector dice a quién estás mirando", () => {
  const plegado = (selectedIds) =>
    renderToStaticMarkup(
      React.createElement(FriendPicker, {
        friends: amistades,
        selectedIds,
        onChange: () => {},
      }),
    );

  it("sin elegir a nadie se mira a todos", () => {
    expect(plegado([])).toContain("Todos tus amigos");
  });

  it("con uno elegido se nombra a ese", () => {
    // Es el caso que pediste: consultar las coincidencias con una sola
    // amistad aunque tengas tres.
    const html = plegado(["f2"]);
    expect(html).toContain("@luis");
    expect(html).not.toContain("Todos tus amigos");
  });

  it("con varios elegidos se nombran, para no tener que abrir", () => {
    // Saber con quién estás mirando no puede costar un toque: los nombres van
    // en la propia fila.
    const html = plegado(["f1", "f2"]);
    expect(html).toContain("@ana");
    expect(html).toContain("@luis");
    expect(html).not.toContain("@marta");
  });

  it("elegir a todos vuelve al estado sin filtro", () => {
    // «Todos» no es una lista de tres: es la ausencia de filtro, para que al
    // añadir una cuarta amistad entre sola.
    expect(plegado(["f1", "f2", "f3"])).toContain("Todos tus amigos");
  });
});
