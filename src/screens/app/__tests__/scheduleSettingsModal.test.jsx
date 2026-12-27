import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../lib/scheduleService", () => ({
  loadSwiftairCalendarSource: vi.fn(),
}));

import { ScheduleSettings } from "../scheduleSettings.jsx";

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

describe("modales de enlace webcal en vista compacta", () => {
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
    await act(async () => {
      root.render(
        React.createElement(ScheduleSettings, {
          airline: "Swiftair",
          schedule: {},
          onAddSchedule: async () => {},
          onDeleteSchedule: async () => {},
          onSyncSchedule: async () => ({}),
        }),
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("centra y limita al viewport los dos diálogos del enlace", async () => {
    const openCurrentLink = [...container.querySelectorAll("button")].find(
      (button) => button.textContent.trim() === "enlace",
    );
    await act(async () => openCurrentLink.click());

    let dialog = container.querySelector('[role="dialog"]');
    expect(dialog.className).toContain("inset-x-4");
    expect(dialog.className).toContain("w-auto");
    expect(dialog.className).toContain("max-h-[calc(100dvh-2rem)]");
    expect(dialog.className).toContain("max-w-lg");

    await act(async () => {
      container.querySelector('[aria-label="Cerrar enlace actual"]').click();
    });
    const openReimport = [...container.querySelectorAll("button")].find(
      (button) => button.textContent.includes("Reimportar"),
    );
    await act(async () => openReimport.click());

    dialog = container.querySelector('[role="dialog"]');
    expect(dialog.className).toContain("inset-x-4");
    expect(dialog.className).toContain("w-auto");
    expect(dialog.className).toContain("max-h-[calc(100dvh-2rem)]");
    expect(dialog.className).toContain("max-w-md");
  });
});
