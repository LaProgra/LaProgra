import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// El modal del evento es donde el usuario pidió que se viera el uso horario:
// sin eso, "18:05" no dice si son las de casa o las del aeropuerto.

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
globalThis.MutationObserver = dom.window.MutationObserver;
globalThis.ResizeObserver = dom.window.ResizeObserver || class { observe() {} unobserve() {} disconnect() {} };
globalThis.IntersectionObserver = dom.window.IntersectionObserver || class { observe() {} unobserve() {} disconnect() {} };
globalThis.getComputedStyle = dom.window.getComputedStyle;
globalThis.requestAnimationFrame = (callback) => setTimeout(callback, 0);
globalThis.cancelAnimationFrame = () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { CalendarView } = await import("../calendarView.jsx");
const { getDateInTimeZone } = await import("../../../lib/timeZone");

// Un vuelo BCN-LGW: en Madrid sale a las 17:05 y en Londres llega a las
// 18:20, que en hora de Madrid son las 19:20. Es el caso que distingue
// "base" de "local".
const PERIODO = getDateInTimeZone("Europe/Madrid");
const vuelo = {
  day: 3,
  month: PERIODO.month,
  year: PERIODO.year,
  label: "BCN-LGW",
  desc: "Barcelona - London",
  flightNumber: "7620",
  startsAt: `${PERIODO.year}-${String(PERIODO.month).padStart(2, "0")}-03T16:05:00.000Z`,
  endsAt: `${PERIODO.year}-${String(PERIODO.month).padStart(2, "0")}-03T18:20:00.000Z`,
  type: "duty",
  legs: [
    {
      sequence: 1,
      originIata: "BCN",
      destinationIata: "LGW",
      departureAt: `${PERIODO.year}-${String(PERIODO.month).padStart(2, "0")}-03T16:05:00.000Z`,
      arrivalAt: `${PERIODO.year}-${String(PERIODO.month).padStart(2, "0")}-03T18:20:00.000Z`,
    },
  ],
};

describe("el modal del evento dice en qué zona se ven las horas", () => {
  let act;
  let React;
  let createRoot;
  let contenedor;
  let root;

  beforeEach(async () => {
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
  });

  async function abrirVuelo(preferencia, evento = vuelo) {
    const schedule = { [evento.day]: [evento] };
    await act(async () => {
      root.render(
        React.createElement(CalendarView, {
          theme: "light",
          profile: { base: "BCN", displayTimeZone: preferencia },
          timeZonePreference: preferencia,
          schedule: { events: schedule, period: PERIODO },
          showSlabTimes: true,
          showRestDayEvents: false,
          // En la app, App.jsx ya resuelve la preferencia a una zona concreta
          // (getDisplayTimeZone). El test lo imita: UTC -> "UTC".
          timeZone: preferencia === "UTC" ? "UTC" : "Europe/Madrid",
          onToggleSlabTimes: () => {},
          onOpenSettings: () => {},
          onOpenSummary: () => {},
          onPeriodChange: () => {},
          onLogout: () => {},
          onAddManualEvent: async () => {},
        }),
      );
    });
    // Abrir el evento desde el calendario.
    const slab = [...contenedor.querySelectorAll("button.slab")].find((button) =>
      button.textContent.includes(evento.label),
    );
    expect(slab, "debe estar el vuelo en el calendario").toBeTruthy();
    await act(async () => {
      slab.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    return contenedor.textContent;
  }

  it("en base, una sola galleta dice que las horas son de Madrid", async () => {
    const texto = await abrirVuelo("base");
    // Una galleta corta, no un bloque de dos líneas.
    expect(texto).toContain("Horario de Madrid (UTC + 1)");
    expect(texto).not.toContain("Horas en");
    expect(texto).not.toContain("Hora de la base");
    // Las dos horas en hora de Madrid.
    expect(texto).toContain("17:05 - 19:20");
  });

  it("en local, la salida en Madrid y la llegada en Londres", async () => {
    const texto = await abrirVuelo("local");
    // La llegada se lee en Londres: 18:20, no 19:20.
    expect(texto).toContain("17:05 - 18:20");
    // En local no se nombra la ciudad: la salida es de Madrid y la llegada de
    // Londres, así que una sola ciudad sería mentira para la mitad de la línea.
    expect(texto).toContain("Horario local");
    expect(texto).not.toContain("Horario de Madrid");
  });

  it("en UTC, la galleta lo dice y da las horas en UTC", async () => {
    // Se elige un vuelo a mediodía: es el que cae en el mismo día visto en UTC
    // y en Madrid, y así el calendario lo pinta donde toca.
    const mediodia = {
      ...vuelo,
      label: "BCN-BRU",
      // 11:24 UTC son las 12:24 en Madrid; 13:26 UTC, las 14:26.
      startsAt: `${vuelo.startsAt.slice(0, 10)}T11:24:00.000Z`,
      endsAt: `${vuelo.startsAt.slice(0, 10)}T13:26:00.000Z`,
      legs: undefined,
    };
    const texto = await abrirVuelo("UTC", mediodia);
    expect(texto).toContain("Horario de UTC");
    expect(texto).toContain("11:24 - 13:26");
  });

  it("en local, el vuelo que cruza de zona enseña las dos horas en su sitio", async () => {
    // BCN-LGW: sale a las 17:05 en Madrid y llega a las 18:20 en Londres. En
    // hora de Madrid esa llegada serían las 19:20, así que si el modo local no
    // funciona se ve 19:20 y el test lo caza.
    const texto = await abrirVuelo("local");
    expect(texto).toContain("17:05 - 18:20");
    expect(texto).not.toContain("17:05 - 19:20");
  });

  it("en local la zona no lleva caja de píldora y se lee con énfasis", async () => {
    // Se pidió quitar la píldora y darle más peso: si alguien la devuelve a un
    // span gris de 11px entre el resto, esto lo caza.
    const texto = await abrirVuelo("local");
    expect(texto).toContain("Horario local");
    const zona = [...contenedor.querySelectorAll("p")].find((p) =>
      p.textContent.trim() === "Horario local",
    );
    expect(zona, "la zona debe estar en el modal").toBeTruthy();
    expect(zona.className).not.toContain("rounded-full");
    expect(zona.className).not.toContain("bg-slate-100");
    expect(zona.className).toContain("font-semibold");
  });

  it("en Local, la firma se lee en la zona del origen", async () => {
    // La firma es en el origen del primer tramo (BCN, Madrid). En Local tiene
    // que ir en hora de Madrid; en la base, en la de la base. Con una base
    // distinta de Madrid (Canarias, UTC+0) las dos se ven distintas y el fallo
    // de leerla siempre en la zona de la vista salta solo.
    const conFirma = {
      ...vuelo,
      firmaAt: `${vuelo.startsAt.slice(0, 10)}T15:20:00.000Z`, // 16:20 Madrid
    };
    const schedule = { [conFirma.day]: [conFirma] };
    await act(async () => {
      root.render(
        React.createElement(CalendarView, {
          theme: "light",
          profile: { base: "LPA", displayTimeZone: "local" },
          timeZonePreference: "local",
          schedule: { events: schedule, period: PERIODO },
          showSlabTimes: true,
          showRestDayEvents: false,
          timeZone: "Atlantic/Canary",
          onToggleSlabTimes: () => {},
          onOpenSettings: () => {},
          onOpenSummary: () => {},
          onPeriodChange: () => {},
          onLogout: () => {},
          onAddManualEvent: async () => {},
        }),
      );
    });
    const slab = [...contenedor.querySelectorAll("button.slab")][0];
    await act(async () => {
      slab.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    const texto = contenedor.textContent;
    // 15:20Z son las 16:20 en Madrid (origen BCN), no las 15:20 en Canarias.
    expect(texto).toContain("Firma");
    expect(texto).toContain("16:20");
    expect(texto).not.toContain("Firma15:20");
  });

  it("al cambiar de base, las horas de Base se releen en la base nueva", async () => {
    // El evento se guarda como instantes UTC, así que cambiar de base en
    // Ajustes no puede mover lo guardado: solo cómo se lee. Si la base pasa de
    // Madrid a Canarias, el mismo vuelo tiene que enseñarse una hora antes.
    async function abrirConBase(base, zona) {
      contenedor.innerHTML = "";
      root = createRoot(contenedor);
      await act(async () => {
        root.render(
          React.createElement(CalendarView, {
            theme: "light",
            profile: { base, displayTimeZone: "base" },
            timeZonePreference: "base",
            schedule: { events: { [vuelo.day]: [vuelo] }, period: PERIODO },
            showSlabTimes: true,
            showRestDayEvents: false,
            timeZone: zona,
            onToggleSlabTimes: () => {},
            onOpenSettings: () => {},
            onOpenSummary: () => {},
            onPeriodChange: () => {},
            onLogout: () => {},
            onAddManualEvent: async () => {},
          }),
        );
      });
      const slab = [...contenedor.querySelectorAll("button.slab")][0];
      await act(async () => {
        slab.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
      });
      return contenedor.textContent;
    }

    const enMadrid = await abrirConBase("BCN", "Europe/Madrid");
    expect(enMadrid).toContain("17:05 - 19:20");
    expect(enMadrid).toContain("Horario de Madrid (UTC + 1)");

    // Misma sesión, base cambiada a Las Palmas (Canarias, UTC+0 en diciembre).
    const enCanarias = await abrirConBase("LPA", "Atlantic/Canary");
    expect(enCanarias).toContain("16:05 - 18:20");
    expect(enCanarias).toContain("Horario de Canarias (UTC + 0)");
  });

  it("en Base, la firma también se lee en la base nueva", async () => {
    // Canarias (UTC+0) y origen Madrid (UTC+1): si la firma se leyera en la
    // zona del origen en vez de en la preferencia, saldría 16:20 en vez de 15:20.
    const conFirma = {
      ...vuelo,
      firmaAt: `${vuelo.startsAt.slice(0, 10)}T15:20:00.000Z`,
    };
    await act(async () => {
      root.render(
        React.createElement(CalendarView, {
          theme: "light",
          profile: { base: "LPA", displayTimeZone: "base" },
          timeZonePreference: "base",
          schedule: { events: { [conFirma.day]: [conFirma] }, period: PERIODO },
          showSlabTimes: true,
          showRestDayEvents: false,
          timeZone: "Atlantic/Canary",
          onToggleSlabTimes: () => {},
          onOpenSettings: () => {},
          onOpenSummary: () => {},
          onPeriodChange: () => {},
          onLogout: () => {},
          onAddManualEvent: async () => {},
        }),
      );
    });
    const slab = [...contenedor.querySelectorAll("button.slab")][0];
    await act(async () => {
      slab.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    // La fila de la firma: el <p> que más cerca tiene el texto "Firma".
    const etiqueta = [...contenedor.querySelectorAll("p")].find(
      (p) => p.textContent.trim() === "Firma",
    );
    const horaFirma = etiqueta?.parentElement?.querySelector("p.font-semibold")
      ?.textContent.trim();
    expect(horaFirma, "la firma debe leerse en hora de Canarias").toBe("15:20");
  });

  it("en base, el mismo vuelo usa la hora de la base para las dos", async () => {
    const texto = await abrirVuelo("base");
    expect(texto).toContain("17:05 - 19:20");
    expect(texto).not.toContain("17:05 - 18:20");
  });
});
