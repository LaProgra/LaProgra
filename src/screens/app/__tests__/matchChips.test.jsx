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
let buildCalendarEvents;
let formatDateTime;
let KIND_STYLES;
beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "test-key");
  ({ buildMarkers, buildCalendarEvents, formatDateTime, KIND_STYLES } = await import("../compareView.jsx"));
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

  it("cada tipo tiene su color, y «Rato libre» no es verde como el día libre", () => {
    // La leyenda distingue cinco tipos; la galleta solo lleva fecha, icono y
    // color. Si dos tipos comparten color, la galleta deja de informar.
    expect(KIND_STYLES.dayoff.idle).toContain("emerald");
    expect(KIND_STYLES.freetime.idle).toContain("orange");
    expect(KIND_STYLES.airport.idle).toContain("red");
    expect(KIND_STYLES.flight.idle).toContain("violet");
    // En ciudad queda neutro a propósito: está por decidir qué hacer con él.
    expect(KIND_STYLES.city.idle).toContain("slate");
    // Y ningún par comparte el mismo color.
    const colores = ["flight", "airport", "city", "dayoff", "freetime"].map(
      (kind) => KIND_STYLES[kind].idle,
    );
    expect(new Set(colores).size).toBe(colores.length);
  });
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

describe("el color de la tarjeta es el de la leyenda", () => {
  // La leyenda decía «Escala» en rojo y la tarjeta la pintaba en azul; el rato
  // libre salía verde en la tarjeta y naranja en la leyenda. El mismo tipo de
  // coincidencia tenía dos colores según dónde se mirara.
  it("cada tipo tiene su tarjeta y su galleta del mismo color", () => {
    const esperado = {
      flight: "violet",
      airport: "red",
      city: "slate",
      dayoff: "emerald",
      freetime: "orange",
    };
    Object.entries(esperado).forEach(([kind, color]) => {
      const estilo = KIND_STYLES[kind];
      expect(estilo.card).toContain(color);
      expect(estilo.iconTone).toContain(color);
      expect(estilo.idle).toContain(color);
    });
  });

  it("el rato libre no comparte color con el día libre", () => {
    // Son cosas distintas y la leyenda las separa: si la tarjeta las pinta
    // igual, la distinción se pierde justo donde se lee.
    expect(KIND_STYLES.freetime.card).not.toBe(KIND_STYLES.dayoff.card);
    expect(KIND_STYLES.freetime.iconTone).not.toBe(KIND_STYLES.dayoff.iconTone);
  });

  it("la escala no se pinta con el azul de las solicitudes", () => {
    expect(KIND_STYLES.airport.card).not.toContain("blue");
    expect(KIND_STYLES.airport.iconTone).not.toContain("blue");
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
