import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Regresión: al volver de «días libres» el resumen se montaba en bucle. Si se
// abre el componente y no se asienta, la app se queda congelada sin ningún
// error en consola (era un bucle asíncrono de renders, no una excepción).
//
// El origen estaba en calculateSummary(): devuelve un Map nuevo en cada
// llamada, así que el useMemo de destinationList nunca memorizaba, el efecto
// que carga las coordenadas corría en cada render y guardaba un array nuevo,
// que a su vez provocaba otro render.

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
  // En algunas versiones de Node `navigator` es de solo lectura.
}
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Element = dom.window.Element;
globalThis.Node = dom.window.Node;
globalThis.getComputedStyle = dom.window.getComputedStyle;
globalThis.requestAnimationFrame = (callback) => setTimeout(callback, 0);
globalThis.cancelAnimationFrame = () => {};

const schedule = {
  1: [
    {
      day: 1,
      month: 9,
      year: 2026,
      type: "duty",
      label: "MAD-LHR",
      flightNumber: "IB3160",
      startsAt: "2026-09-01T06:00:00Z",
      endsAt: "2026-09-01T08:00:00Z",
    },
  ],
  2: [
    {
      day: 2,
      month: 9,
      year: 2026,
      type: "duty",
      label: "MAD-BCN",
      flightNumber: "IB3161",
      startsAt: "2026-09-02T06:00:00Z",
      endsAt: "2026-09-02T08:00:00Z",
    },
  ],
  3: [
    {
      day: 3,
      month: 9,
      year: 2026,
      type: "duty",
      label: "MAD-CDG",
      flightNumber: "IB3162",
      startsAt: "2026-09-03T06:00:00Z",
      endsAt: "2026-09-03T08:00:00Z",
    },
  ],
  4: [
    {
      day: 4,
      month: 9,
      year: 2026,
      type: "duty",
      label: "ORY-MAD",
      flightNumber: "IB3163",
      startsAt: "2026-09-04T08:00:00Z",
      endsAt: "2026-09-04T10:00:00Z",
    },
  ],
};

describe("SummaryView", () => {
  let act;
  let React;
  let createRoot;
  let contenedor;
  let root;
  let originalMatchMedia;

  beforeEach(async () => {
    originalMatchMedia = window.matchMedia;
    // Los módulos se cargan aquí: las coordenadas de los aeropuertos se
    // guardan en una variable de módulo, así que hay que empezar en limpio.
    ({ act } = await import("react"));
    React = await import("react");
    ({ createRoot } = await import("react-dom/client"));
    contenedor = document.createElement("div");
    document.body.appendChild(contenedor);
    root = createRoot(contenedor);
  });

  afterEach(() => {
    act(() => root.unmount());
    contenedor.remove();
    if (originalMatchMedia === undefined) delete window.matchMedia;
    else window.matchMedia = originalMatchMedia;
  });

  it("se asienta en unos pocos renders y pinta el mapa", async () => {
    const { SummaryView } = await import("../summaryView.jsx");
    let renders = 0;

    function Contador(props) {
      renders += 1;
      return React.createElement(SummaryView, props);
    }

    await act(async () => {
      root.render(
        React.createElement(Contador, {
          schedule,
          schedulePeriod: { month: 9, year: 2026 },
          timeZone: "Europe/Madrid",
          profile: { base: "MAD" },
          restCodes: new Set(),
          onOpenFreeDays: () => {},
          onPeriodChange: () => {},
          onBack: () => {},
        }),
      );
    });
    // Margen para que se resuelvan las coordenadas del CSV.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
    });

    // Con el bucle, esto superaba los 200 renders en medio segundo.
    expect(renders).toBeLessThan(10);
    const header = contenedor.querySelector("header");
    expect(header.className).toContain("justify-between");
    expect(header.className).toContain("items-center");
    expect(contenedor.textContent).toContain("Pernoctas fuera de base");
    expect(contenedor.textContent).toContain("Pernocta más larga");
    await act(async () => {
      contenedor
        .querySelector('[aria-label="Más información sobre Pernoctas fuera de base"]')
        .click();
    });
    expect(contenedor.textContent).toContain("CDG → ORY");
    expect(contenedor.textContent).not.toContain("Escala más larga");
    expect(contenedor.querySelector(".leaflet-container")).not.toBeNull();
  }, 15000);

  it("abre la información en un modal compacto al pulsar la tarjeta", async () => {
    const { SummaryView } = await import("../summaryView.jsx");
    window.matchMedia = () => ({ matches: true });
    await act(async () => {
      root.render(
        React.createElement(SummaryView, {
          schedule,
          schedulePeriod: { month: 9, year: 2026 },
          timeZone: "Europe/Madrid",
          profile: { base: "MAD" },
          restCodes: new Set(),
          onOpenFreeDays: () => {},
          onPeriodChange: () => {},
        }),
      );
    });

    const card = contenedor.querySelector(
      '[aria-label="Más información sobre Días libres"]',
    );
    expect(card.textContent).not.toContain("Sin vuelos, cursos ni guardias");
    await act(async () => card.click());

    const dialog = contenedor.querySelector(
      '[role="dialog"][aria-labelledby="metric-info-title-free-days"]',
    );
    expect(dialog.textContent).toContain(
      "Sin vuelos, cursos ni guardias; incluye vacaciones y descansos",
    );
    expect(document.body.style.overflow).toBe("hidden");

    await act(async () => {
      dialog
        .querySelector('[aria-label="Cerrar información de Días libres"]')
        .click();
    });
    expect(contenedor.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });

  it("suma solo horas de eventos con tramos reales de vuelo", async () => {
    const { calculateSummary } = await import("../summaryView.jsx");
    const summary = calculateSummary(
      {
        1: [
          {
            day: 1,
            month: 9,
            year: 2026,
            type: "duty",
            label: "MAD-BCN",
            flightNumber: "IB100",
            startsAt: "2026-09-01T06:00:00Z",
            endsAt: "2026-09-01T08:00:00Z",
            legs: [
              {
                sequence: 1,
                originIata: "MAD",
                destinationIata: "BCN",
                departureAt: "2026-09-01T06:00:00Z",
                arrivalAt: "2026-09-01T08:00:00Z",
              },
            ],
          },
          {
            day: 1,
            month: 9,
            year: 2026,
            type: "duty",
            label: "XQ",
            startsAt: "2026-09-01T09:00:00Z",
            endsAt: "2026-09-01T13:00:00Z",
          },
          {
            day: 1,
            month: 9,
            year: 2026,
            type: "training",
            label: "SIMR",
            startsAt: "2026-09-01T13:00:00Z",
            endsAt: "2026-09-01T15:00:00Z",
          },
          {
            day: 1,
            month: 9,
            year: 2026,
            type: "training",
            label: "ART",
            startsAt: "2026-09-01T15:00:00Z",
            endsAt: "2026-09-01T16:00:00Z",
          },
        ],
      },
      { month: 9, year: 2026 },
      "Europe/Madrid",
      "MAD",
    );

    expect(summary.totalHours).toBe(2);
    expect(summary.longest).toBe(2);
    // Las otras actividades siguen marcando el día 1 como trabajado para los días libres.
    expect(summary.freeDays).toBe(29);
  });

  it("calcula la pernocta más larga solo fuera de base y atravesando una noche local", async () => {
    const { calculateSummary } = await import("../summaryView.jsx");
    const flight = (day, origin, destination, departureAt, arrivalAt) => ({
      day,
      month: 9,
      year: 2026,
      type: "duty",
      label: `${origin}-${destination}`,
      flightNumber: "IB100",
      startsAt: departureAt,
      endsAt: arrivalAt,
      legs: [
        {
          sequence: 1,
          originIata: origin,
          destinationIata: destination,
          departureAt,
          arrivalAt,
        },
      ],
    });
    const summary = calculateSummary(
      {
        1: [
          flight("1", "MAD", "BCN", "2026-09-01T06:00:00Z", "2026-09-01T08:00:00Z"),
        ],
        2: [
          flight("2", "BCN", "MAD", "2026-09-02T08:00:00Z", "2026-09-02T10:00:00Z"),
        ],
        4: [
          flight("4", "MAD", "LHR", "2026-09-04T06:00:00Z", "2026-09-04T08:00:00Z"),
        ],
        6: [
          flight("6", "LHR", "MAD", "2026-09-06T09:00:00Z", "2026-09-06T11:00:00Z"),
        ],
        7: [
          flight("7", "MAD", "CDG", "2026-09-07T06:00:00Z", "2026-09-07T08:00:00Z"),
        ],
        8: [
          flight("8", "ORY", "MAD", "2026-09-08T08:00:00Z", "2026-09-08T10:00:00Z"),
        ],
      },
      { month: 9, year: 2026 },
      "Europe/Madrid",
      "MAD",
    );

    expect(summary.longestPernocta).toMatchObject({
      airport: "LHR",
      hours: 49,
    });
    // Una noche en Barcelona, dos en Londres y una en París entre CDG y ORY.
    expect(summary.totalPernoctas).toBe(4);
    expect(summary.pernoctaIatas).toContain("CDG → ORY");
  });

  it("no cuenta una espera diurna fuera de base como pernocta", async () => {
    const { calculateSummary } = await import("../summaryView.jsx");
    const flight = (day, origin, destination, departureAt, arrivalAt) => ({
      day,
      month: 9,
      year: 2026,
      type: "duty",
      label: `${origin}-${destination}`,
      flightNumber: "IB100",
      startsAt: departureAt,
      endsAt: arrivalAt,
      legs: [
        {
          sequence: 1,
          originIata: origin,
          destinationIata: destination,
          departureAt,
          arrivalAt,
        },
      ],
    });
    const summary = calculateSummary(
      {
        1: [
          flight("1", "MAD", "BCN", "2026-09-01T06:00:00Z", "2026-09-01T08:00:00Z"),
          flight("1", "BCN", "MAD", "2026-09-01T12:00:00Z", "2026-09-01T14:00:00Z"),
        ],
      },
      { month: 9, year: 2026 },
      "Europe/Madrid",
      "MAD",
    );

    expect(summary.longestPernocta).toBeUndefined();
  });

  it("despliega la información dentro de la tarjeta en escritorio", async () => {
    const { SummaryView } = await import("../summaryView.jsx");
    window.matchMedia = () => ({ matches: false });
    await act(async () => {
      root.render(
        React.createElement(SummaryView, {
          schedule,
          schedulePeriod: { month: 9, year: 2026 },
          timeZone: "Europe/Madrid",
          profile: { base: "MAD" },
          restCodes: new Set(),
          onOpenFreeDays: () => {},
          onPeriodChange: () => {},
        }),
      );
    });

    const card = contenedor.querySelector(
      '[aria-label="Más información sobre Madrugones"]',
    );
    await act(async () => card.click());

    const disclosure = contenedor.querySelector("#metric-info-early-desktop");
    expect(disclosure.className).toContain("lg:block");
    expect(disclosure.textContent).toContain("Antes de 08:00");
    expect(disclosure.className).toContain("hidden");
    expect(document.body.style.overflow).toBe("");
  });
});
