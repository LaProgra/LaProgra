import { JSDOM } from "jsdom";
import { beforeAll, describe, expect, it, vi } from "vitest";

// El color de cada tipo de coincidencia tiene que ser el mismo en la barra del
// mes, en la leyenda y en el detalle del día. Antes vivía duplicado y se
// desincronizaba: la tarjeta pintaba la escala en azul y la leyenda en rojo.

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

// Las utilidades se mudaron con la pantalla que las usaba: los colores y la
// leyenda al calendario de coincidencias, el reparto por días al calendario.
let buildCalendarEvents;
let formatDateTime;
let KIND_STYLES;
beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "test-key");
  ({ buildCalendarEvents, formatDateTime, KIND_STYLES } = await import(
    "../matchCalendar.jsx"
  ));
});

describe("las horas se leen en la zona del calendario", () => {
  it("medianoche de Madrid no se enseña como las 23:00 del día anterior", () => {
    // El fallo de fondo del día 2 de diciembre: el formateador usaba la zona
    // del navegador. En un navegador en UTC, el inicio del día (23:00Z del día
    // anterior) salía como «1 dic, 23:00» y el final del rato como «13:50»,
    // mezclando dos escalas en la misma tarjeta.
    const inicioDelDia2 = "2026-12-01T23:00:00.000Z";
    expect(formatDateTime(inicioDelDia2, "Europe/Madrid")).toContain("2 dic");
    expect(formatDateTime(inicioDelDia2, "Europe/Madrid")).toContain("00:00");
  });

  it("sin zona explícita se usa la del navegador, no se inventa una", () => {
    // No se rompe lo que ya usaba el formateador en el resto de la app.
    const valor = "2026-12-01T23:00:00.000Z";
    expect(formatDateTime(valor)).toBe(
      new Intl.DateTimeFormat("es-ES", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(valor)),
    );
  });
});

describe("un color por tipo, y el mismo en todas partes", () => {
  it("cada tipo tiene su color, en la barra y en la leyenda", () => {
    const esperado = {
      flight: "violet",
      simulator: "cyan",
      airport: "red",
      city: "slate",
      dayoff: "emerald",
      freetime: "orange",
    };
    Object.entries(esperado).forEach(([kind, color]) => {
      expect(KIND_STYLES[kind].barra).toContain(color);
      expect(KIND_STYLES[kind].tono).toContain(color);
    });
  });

  it("el rato libre no comparte color con el día libre", () => {
    // Son cosas distintas y la leyenda las separa: si la barra las pinta
    // igual, la distinción se pierde justo donde se lee.
    expect(KIND_STYLES.freetime.barra).not.toBe(KIND_STYLES.dayoff.barra);
  });

  it("la escala no se pinta con el azul de las solicitudes", () => {
    expect(KIND_STYLES.airport.barra).not.toContain("blue");
    expect(KIND_STYLES.airport.tono).not.toContain("blue");
  });

  it("dos tipos distintos nunca comparten color", () => {
    // Con ocho tipos y cinco colores, un par repetido haría que la leyenda
    // mintiera en la casilla.
    const barras = Object.values(KIND_STYLES).map((estilo) => estilo.barra);
    expect(new Set(barras).size).toBe(barras.length);
  });
});

describe("el calendario coloca cada evento en su día", () => {
  const yo = (events) => [{ id: "me", events }];

  it("un vuelo de madrugada cae en su día, no en el anterior", () => {
    // 00:30 en Madrid del día 2 son las 23:30 UTC del día 1. Con `getDate()`
    // (zona del navegador, aquí UTC) el vuelo aparecía el día 1.
    const event = { id: "v", startsAt: "2026-12-01T23:30:00.000Z" };
    const porDia = buildCalendarEvents(yo([event]), ["me"], {
      timeZone: "Europe/Madrid",
    });
    expect(Object.keys(porDia)).toEqual(["2"]);
  });

  it("si el evento trae día propio, manda ese", () => {
    // Los descansos del importador traen `day` y ninguna hora.
    const porDia = buildCalendarEvents(yo([{ id: "d", day: 7, label: "L" }]), ["me"], {
      timeZone: "Europe/Madrid",
    });
    expect(Object.keys(porDia)).toEqual(["7"]);
  });

  it("un evento sin fecha válida no se coloca en el día 1", () => {
    // Antes caía en el 1 por el valor de reserva, escondiendo datos rotos.
    const porDia = buildCalendarEvents(
      yo([{ id: "roto" }, { id: "roto2", startsAt: "no-es-una-fecha" }]),
      ["me"],
      { timeZone: "Europe/Madrid" },
    );
    expect(porDia).toEqual({});
  });

  it("solo entran las personas marcadas", () => {
    const usuarios = [
      { id: "me", events: [{ id: "a", day: 3 }] },
      { id: "amigo", events: [{ id: "b", day: 4 }] },
    ];
    const porDia = buildCalendarEvents(usuarios, ["me"], { timeZone: "Europe/Madrid" });
    expect(Object.keys(porDia)).toEqual(["3"]);
  });

  it("cada evento lleva el color de su dueño", () => {
    const porDia = buildCalendarEvents(yo([{ id: "a", day: 3 }]), ["me"], {
      timeZone: "Europe/Madrid",
      colorFor: () => "COLOR",
    });
    expect(porDia[3][0].calendarColor).toBe("COLOR");
  });
});
