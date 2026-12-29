import { JSDOM } from "jsdom";
import { beforeAll, describe, expect, it, vi } from "vitest";

// Los tres umbrales del calendario:
//   sin amistades  -> no hay conmutador Actividades/Coincidencias
//   una amistad    -> aparece el conmutador y el selector para poder ocultarla
//   dos o más      -> el selector permite elegir cualquier subconjunto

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
let buildColorFor;

beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "test-key");
  React = await import("react");
  ({ renderToStaticMarkup } = await import("react-dom/server"));
  ({ CalendarView } = await import("../calendarView.jsx"));
  ({ FriendPicker } = await import("../friendPicker.jsx"));
  ({ buildColorFor } = await import("../../../lib/matchPeople.js"));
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

  it("ofrece escoger una paleta cuando se ven solo actividades propias", () => {
    const solo = calendario({ friends: [amistades[0]], friendIds: [] });
    const conAmiga = calendario({ friends: [amistades[0]], friendIds: ["f1"] });

    expect(solo).toContain("Elegir paleta de colores para mis actividades");
    expect(solo).toContain("Paleta 1");
    expect(conAmiga).not.toContain("Elegir paleta de colores para mis actividades");
  });

  it("con una amistad aparece el conmutador", () => {
    const html = calendario({ friends: [amistades[0]], friendIds: ["f1"] });
    expect(html).toContain("Coincidencias");
    expect(html).toContain("Ver");
    expect(html).toContain("lucide-eye");
    expect(html.indexOf("Ver")).toBeLessThan(html.indexOf("Actividades"));
    expect(html).toContain("col-span-2 row-start-2");
    expect(html).toContain("lg:order-2");
    expect(html).toContain("lg:order-3");
  });

  it("no muestra en enero como actividad el último evento de diciembre cargado como contexto", () => {
    const html = calendario({
      schedule: {
        events: {},
        period: { month: 1, year: 2027 },
      },
      friends: [amistades[0]],
      friendIds: ["f1"],
      matchUsers: [
        {
          ...amistades[0],
          events: [
            {
              id: "context-dec-31",
              day: 31,
              month: 12,
              year: 2026,
              startsAt: "2026-12-31T10:00:00Z",
              label: "CONTEXTO DICIEMBRE",
              type: "duty",
            },
            {
              id: "jan-3",
              day: 3,
              month: 1,
              year: 2027,
              startsAt: "2027-01-03T10:00:00Z",
              label: "TURNO ENERO",
              type: "duty",
            },
          ],
        },
      ],
      matchColorFor: buildColorFor([{ id: "me" }, ...amistades]),
    });

    expect(html).not.toContain("CONTEXTO DICIEMBRE");
    expect(html).toContain("TURNO ENERO");
  });

  it("mantiene todos los eventos propios en un color distinto al de las amistades", () => {
    const ownEvent = {
      id: "own-1",
      day: 5,
      month: 12,
      year: 2026,
      label: "MIO",
      type: "manual",
    };
    const ownEventTwo = {
      id: "own-2",
      day: 5,
      month: 12,
      year: 2026,
      label: "MIO B",
      type: "flight",
    };
    const friendEvent = {
      id: "friend-1",
      day: 5,
      month: 12,
      year: 2026,
      label: "AMIGA",
      type: "manual",
    };
    const html = calendario({
      schedule: {
        events: { 5: [ownEvent, ownEventTwo] },
        period: { month: 12, year: 2026 },
      },
      friends: [amistades[0]],
      friendIds: ["f1"],
      matchUsers: [{ ...amistades[0], events: [friendEvent] }],
      matchColorFor: buildColorFor([{ id: "me" }, ...amistades]),
    });
    const slabs = [...html.matchAll(/<button class="slab[^>]*>[\s\S]*?<\/button>/g)].map(
      ([slab]) => slab,
    );
    const ownSlabs = slabs.filter((slab) => slab.includes("MIO"));
    const friendSlab = slabs.find((slab) => slab.includes("AMIGA"));

    expect(ownSlabs).toHaveLength(2);
    ownSlabs.forEach((slab) => {
      expect(slab).toContain("bg-sky-50");
      expect(slab).not.toContain("bg-violet-50");
    });
    expect(friendSlab).toContain("bg-violet-50");
  });

  it("oculta del calendario las etiquetas marcadas como descanso", () => {
    const eventos = [
      {
        id: "rest-code",
        day: 5,
        month: 12,
        year: 2026,
        label: "ASUNTOS PROPIOS",
        type: "duty",
      },
      {
        id: "work-event",
        day: 5,
        month: 12,
        year: 2026,
        label: "MAD-BCN",
        type: "duty",
      },
    ];
    const renderAgenda = (showRestDayEvents) =>
      calendario({
        schedule: {
          events: { 5: eventos },
          period: { month: 12, year: 2026 },
        },
        restCodes: new Set(["ASUNTOS PROPIOS"]),
        showRestDayEvents,
      });

    expect(renderAgenda(false)).not.toContain("ASUNTOS PROPIOS");
    expect(renderAgenda(false)).toContain("MAD-BCN");
    expect(renderAgenda(true)).toContain("ASUNTOS PROPIOS");
  });

  it("sin amistades elegidas no muestra un aviso ni activa coincidencias", () => {
    const html = calendario({ friends: [amistades[0]], friendIds: [], showMatches: true });
    expect(html).not.toMatch(/disabled=""[^>]*>Coincidencias/);
    expect(html).not.toContain("Elige al menos una amistad para ver coincidencias.");
    expect(html).toMatch(/aria-pressed="true" class="[^"]*">Actividades/);
    expect(html).not.toContain("No hay ninguna amistad elegida");
  });

  it("tras pulsar Coincidencias, seleccionar un amigo navega a esa capa", async () => {
    const { createRoot } = await import("react-dom/client");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
    const originalWindowRequestAnimationFrame = window.requestAnimationFrame;
    globalThis.requestAnimationFrame = (callback) => {
      callback();
      return 1;
    };
    window.requestAnimationFrame = globalThis.requestAnimationFrame;

    function Harness() {
      const [friendIds, setFriendIds] = React.useState([]);
      const [showMatches, setShowMatches] = React.useState(false);
      return React.createElement(CalendarView, {
        theme: "light",
        profile: { base: "MAD", username: "yo" },
        schedule: { events: {}, period: { month: 12, year: 2026 } },
        timeZone: "Europe/Madrid",
        friends: [amistades[0]],
        friendIds,
        onFriendIdsChange: setFriendIds,
        onPeriodChange: () => {},
        showMatches,
        onToggleMatches: () => setShowMatches((value) => !value),
      });
    }

    await React.act(async () => root.render(React.createElement(Harness)));
    const coincidencias = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Coincidencias",
    );
    await React.act(async () => coincidencias.click());
    expect(container.querySelector('button[aria-expanded="true"]')).not.toBeNull();

    const selector = container.querySelector(".absolute");
    const ana = [...selector.querySelectorAll("button")].find(
      (button) => button.textContent.includes("@ana"),
    );
    await React.act(async () => ana.click());

    const botonCoincidencias = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Coincidencias",
    );
    expect(botonCoincidencias.getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain("No hay programación disponible para esta selección");
    expect(container.querySelector('button[aria-expanded="true"]')).toBeNull();

    await React.act(async () => root.unmount());
    if (originalRequestAnimationFrame === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = originalRequestAnimationFrame;
    if (originalWindowRequestAnimationFrame === undefined) delete window.requestAnimationFrame;
    else window.requestAnimationFrame = originalWindowRequestAnimationFrame;
    container.remove();
  });

  it("con una sola amistad muestra el selector para poder ocultarla", () => {
    const html = renderToStaticMarkup(
      React.createElement(FriendPicker, {
        friends: [amistades[0]],
        selectedIds: ["f1"],
        onChange: () => {},
        open: true,
      }),
    );
    expect(html).toContain("Ver");
    expect(html).toContain("Todos");
    expect(html).toContain('aria-expanded="true"');
    expect(html).toMatch(/class="hidden truncate text-slate-400 lg:inline">MAD<\/span>/);
  });

  it("permitir desmarcar todos deja el calendario solo con actividades propias", () => {
    const html = renderToStaticMarkup(
      React.createElement(FriendPicker, {
        friends: [amistades[0]],
        selectedIds: [],
        onChange: () => {},
      }),
    );
    expect(html).toContain("Solo tú");
  });

  it("se puede desmarcar Todos para ver solo lo propio", async () => {
    const { createRoot } = await import("react-dom/client");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const onChange = vi.fn();
    const root = createRoot(container);

    await React.act(async () => {
      root.render(
        React.createElement(FriendPicker, {
          friends: [amistades[0]],
          selectedIds: ["f1"],
          onChange,
        }),
      );
    });
    await React.act(async () => {
      container.querySelector('button[aria-expanded="false"]').click();
    });
    const dropdown = container.querySelector(".absolute");
    expect(dropdown).not.toBeNull();
    expect(dropdown.className).toContain("z-50");
    const todos = container.querySelector('button[aria-pressed="true"]');
    await React.act(async () => todos.click());

    expect(onChange).toHaveBeenCalledWith([]);
    await React.act(async () => root.unmount());
    container.remove();
  });

  it("el desplegable se cierra al pulsar fuera", async () => {
    const { createRoot } = await import("react-dom/client");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await React.act(async () => {
      root.render(
        React.createElement(FriendPicker, {
          friends: [amistades[0]],
          selectedIds: ["f1"],
          onChange: () => {},
        }),
      );
    });
    await React.act(async () => {
      container.querySelector('button[aria-expanded="false"]').click();
    });
    expect(container.querySelector(".absolute")).not.toBeNull();
    await React.act(async () => {
      document.body.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
    });
    expect(container.querySelector(".absolute")).toBeNull();

    await React.act(async () => root.unmount());
    container.remove();
  });

  it("con dos amistades sí hay selector", () => {
    const html = renderToStaticMarkup(
      React.createElement(FriendPicker, {
        friends: amistades.slice(0, 2),
        selectedIds: amistades.slice(0, 2).map((friend) => friend.id),
        onChange: () => {},
      }),
    );
    expect(html).toContain("Todos");
    expect(html).toContain("Ver");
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

  it("sin elegir amistades se muestran solo las actividades propias", () => {
    expect(plegado([])).toContain("Solo tú");
  });

  it("con uno elegido se nombra a ese", () => {
    // Es el caso que pediste: consultar las coincidencias con una sola
    // amistad aunque tengas tres.
    const html = plegado(["f2"]);
    expect(html).toContain("@luis");
    expect(html).not.toContain("Todos");
  });

  it("con varios elegidos la fila resume cuántas amistades se miran", () => {
    expect(plegado(["f1", "f2"])).toContain("2 amistades");
  });

  it("elegir a todos vuelve al estado sin filtro", () => {
    // «Todos» no es una lista de tres: es la ausencia de filtro, para que al
    // añadir una cuarta amistad entre sola.
    expect(plegado(["f1", "f2", "f3"])).toContain("Todos");
  });
});
