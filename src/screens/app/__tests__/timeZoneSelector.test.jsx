import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Lo que ve la persona: que el selector ofrezca las cuatro opciones, que el
// aviso de Horarios diga en qué zona se están viendo las horas y que el modal
// del evento lo repita.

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
globalThis.getComputedStyle = dom.window.getComputedStyle;
globalThis.requestAnimationFrame = (callback) => setTimeout(callback, 0);
globalThis.cancelAnimationFrame = () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { TimeZoneSelector } = await import("../appNav.jsx");

describe("selector de uso horario", () => {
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

  function montar(props) {
    act(() => {
      root.render(
        React.createElement(TimeZoneSelector, {
          baseIata: "BCN",
          baseTimeZone: "Europe/Madrid",
          displayTimeZone: "Europe/Madrid",
          onTimeZoneChange: () => {},
          ...props,
        }),
      );
    });
  }

  it("ofrece Base, Local, UTC y Otro", () => {
    montar({ timeZonePreference: "base" });
    const opciones = [
      ...contenedor.querySelectorAll("#time-zone-mode option"),
    ].map((option) => option.textContent.trim());

    expect(opciones).toEqual(["Base (BCN)", "Local", "UTC", "Otro…"]);
  });

  it("enseña la zona elegida para base", () => {
    montar({ timeZonePreference: "base" });
    expect(contenedor.textContent).toContain("BCN · Madrid");
    expect(contenedor.textContent).toContain("Hora de la base");
  });

  it("en Local avisa de que cada hora va en su sitio", () => {
    montar({ timeZonePreference: "local" });
    expect(contenedor.textContent).toContain("Hora local");
    expect(contenedor.textContent).toContain("Cada hora en el sitio donde ocurre");
  });

  it("en UTC lo dice sin adornos", () => {
    montar({ timeZonePreference: "UTC" });
    expect(contenedor.textContent).toContain("UTC");
    expect(contenedor.textContent).toContain("Hora universal");
  });

  it("con otro uso horario enseña cuál es y permite cambiarlo", () => {
    montar({ timeZonePreference: "America/New_York" });
    const selector = contenedor.querySelector(
      'select[aria-label="Elegir otro uso horario"]',
    );
    expect(selector, "debe haber un segundo selector").toBeTruthy();
    expect(selector.value).toBe("America/New_York");
    expect(contenedor.textContent).toContain("Nueva York");
  });

  it("al elegir Local avisa al padre con 'local'", () => {
    const cambios = [];
    montar({
      timeZonePreference: "base",
      onTimeZoneChange: (value) => cambios.push(value),
    });
    const select = contenedor.querySelector("#time-zone-mode");
    act(() => {
      select.value = "local";
      select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    expect(cambios).toEqual(["local"]);
  });
});
