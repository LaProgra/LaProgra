import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// El aviso de la zona vivía en la cabecera del calendario y empujaba hacia
// abajo todo el contenido. Ahora vive en la navegación: panel de la izquierda
// en escritorio, franja sobre la barra inferior en compacto.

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

const { AppNav } = await import("../appNav.jsx");

const props = {
  active: "calendar",
  setActive: () => {},
  timeZonePreference: "base",
  baseIata: "BCN",
  baseTimeZone: "Europe/Madrid",
  displayTimeZone: "Europe/Madrid",
  onTimeZoneChange: () => {},
  onLogout: () => {},
};

describe("el aviso de zona no ocupa la cabecera", () => {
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

  async function montar(extra) {
    await act(async () => {
      root.render(React.createElement(AppNav, { ...props, ...extra }));
    });
  }

  async function avisarHorarios() {
    await act(async () => {
      window.dispatchEvent(
        new dom.window.CustomEvent("calendar:times-visible", { detail: true }),
      );
    });
  }

  const aviso = () =>
    [...contenedor.querySelectorAll('[role="status"]')].find((nodo) =>
      nodo.textContent.includes("Horario"),
    );

  it("en escritorio va dentro del panel de la izquierda", async () => {
    await montar({ desktop: true });
    await avisarHorarios();
    const nodo = aviso();
    expect(nodo, "el aviso debe estar en el panel").toBeTruthy();
    expect(nodo.textContent).toContain("Horario de Madrid (UTC + 1)");
    // Dentro del <aside>, que es la columna de la izquierda.
    expect(nodo.closest("aside")).toBeTruthy();
    // Y por encima de los botones: el aviso se lee antes de actuar.
    const botonCrear = [...contenedor.querySelectorAll("button")].find((b) =>
      b.textContent.includes("Crear"),
    );
    expect(
      nodo.compareDocumentPosition(botonCrear) &
        dom.window.Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("en compacto va en una franja sobre la barra inferior", async () => {
    await montar({ desktop: false });
    await avisarHorarios();
    const nodo = aviso();
    expect(nodo, "el aviso debe estar en la franja").toBeTruthy();
    // La franja es fixed y está fuera del <aside> de escritorio.
    const franja = nodo.closest(".fixed");
    expect(franja).toBeTruthy();
    expect(franja.className).toContain("bottom-[calc(64px");
    expect(nodo.closest("aside")).toBeFalsy();
  });

  it("sin horarios activados no aparece", async () => {
    await montar({ desktop: true });
    await act(async () => {
      window.dispatchEvent(
        new dom.window.CustomEvent("calendar:times-visible", { detail: false }),
      );
    });
    expect(aviso()).toBeFalsy();
  });

  it("en Local dice Horario local, sin ciudad", async () => {
    await montar({ desktop: true, timeZonePreference: "local" });
    await avisarHorarios();
    expect(aviso().textContent).toContain("Horario local");
    expect(aviso().textContent).not.toContain("Madrid");
  });

  it("fuera del calendario no se enseña", async () => {
    await montar({ desktop: true, active: "settings" });
    await avisarHorarios();
    expect(aviso()).toBeFalsy();
  });
});
