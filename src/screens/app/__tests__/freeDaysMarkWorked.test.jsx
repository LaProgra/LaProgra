import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Flujo real de la pantalla: abrir un día libre, marcar «trabajado», elegir
// categoría y guardar. Comprueba que el evento que se manda al padre es un
// evento normal (el mismo que se guarda en el calendario).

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
  // `navigator` es de solo lectura en algunas versiones de Node.
}
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Element = dom.window.Element;
globalThis.Node = dom.window.Node;
globalThis.getComputedStyle = dom.window.getComputedStyle;
globalThis.requestAnimationFrame = (callback) => setTimeout(callback, 0);
globalThis.cancelAnimationFrame = () => {};

// React 18 solo aplica las actualizaciones dentro de act si el entorno lo
// declara. Sin esta marca, los setState del click se quedan en la cola.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { FreeDaysView } = await import("../freeDaysView.jsx");

const schedule = {
  5: [
    {
      day: 5,
      month: 12,
      year: 2026,
      type: "rest",
      label: "VAC",
    },
  ],
};

describe("días libres: marcar un día como trabajado", () => {
  let act;
  let React;
  let createRoot;
  let container;
  let root;

  beforeEach(async () => {
    ({ act } = await import("react"));
    React = await import("react");
    ({ createRoot } = await import("react-dom/client"));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function montar(onMarkWorked) {
    return act(async () => {
      root.render(
        React.createElement(FreeDaysView, {
          schedule,
          schedulePeriod: { month: 12, year: 2026 },
          timeZone: "Europe/Madrid",
          restCodes: new Set(),
          onToggleRestCode: async () => {},
          onMarkWorked,
          onBack: () => {},
          onPeriodChange: () => {},
        }),
      );
    });
  }

  it("crea un evento de trabajo con la categoría elegida", async () => {
    const onMarkWorked = vi.fn(async () => {});
    await montar(onMarkWorked);

    // Abrir el día 5, que está libre.
    const dia5 = container.querySelector('button[aria-label="Día 5: libre"]');
    expect(dia5).not.toBeNull();
    act(() => {
      dia5.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    // El botón de marcar solo aparece en días libres.
    const marcar = [...container.querySelectorAll("button")].find((button) =>
      button.textContent.includes("Marcar como trabajado"),
    );
    expect(marcar, "debe ofrecerse marcar el día libre").toBeTruthy();
    act(() => {
      marcar.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });

    // Elegir «Simulador».
    const simulador = [...container.querySelectorAll("button")].find((button) =>
      button.textContent.includes("Simulador"),
    );
    expect(simulador).toBeTruthy();
    act(() => {
      simulador.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });

    // Guardar.
    const guardar = [...container.querySelectorAll("button")].find((button) =>
      button.textContent.includes("Marcar trabajado"),
    );
    expect(guardar).toBeTruthy();
    await act(async () => {
      guardar.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });

    expect(onMarkWorked).toHaveBeenCalledTimes(1);
    const evento = onMarkWorked.mock.calls[0][0];
    expect(evento).toMatchObject({
      type: "simulator",
      source: "manual",
      day: 5,
      month: 12,
      year: 2026,
    });
    // 5 de diciembre a las 09:00 en Madrid.
    expect(evento.startsAt).toBe("2026-12-05T08:00:00.000Z");
  }, 20000);

  it("no ofrece marcar un día que ya está trabajado", async () => {
    const onMarkWorked = vi.fn();
    await montar(onMarkWorked);

    // El día 6 no tiene nada: es libre, así que sí se ofrece.
    const dia6 = container.querySelector('button[aria-label="Día 6: libre"]');
    expect(dia6).not.toBeNull();

    // Un día trabajado (con un vuelo) no debe ofrecerlo.
    await act(async () => {
      root.render(
        React.createElement(FreeDaysView, {
          schedule: {
            6: [
              {
                day: 6,
                month: 12,
                year: 2026,
                type: "duty",
                label: "MAD-BCN",
              },
            ],
          },
          schedulePeriod: { month: 12, year: 2026 },
          timeZone: "Europe/Madrid",
          restCodes: new Set(),
          onToggleRestCode: async () => {},
          onMarkWorked,
          onBack: () => {},
          onPeriodChange: () => {},
        }),
      );
    });

    const trabajado = container.querySelector(
      'button[aria-label="Día 6: trabajado"]',
    );
    expect(trabajado).not.toBeNull();
    await act(async () => {
      trabajado.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });

    const marcar = [...container.querySelectorAll("button")].find((button) =>
      button.textContent.includes("Marcar como trabajado"),
    );
    expect(marcar).toBeFalsy();
  }, 20000);
});
