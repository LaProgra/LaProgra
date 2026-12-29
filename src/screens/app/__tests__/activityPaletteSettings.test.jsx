import { JSDOM } from "jsdom";
import { beforeAll, describe, expect, it, vi } from "vitest";

let React;
let act;
let createRoot;
let renderToStaticMarkup;
let SettingsView;
let dom;

beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "test-key");
  dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "https://app.test/",
  });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Element = dom.window.Element;
  globalThis.Node = dom.window.Node;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  React = await import("react");
  ({ act } = React);
  ({ createRoot } = await import("react-dom/client"));
  ({ renderToStaticMarkup } = await import("react-dom/server"));
  ({ SettingsView } = await import("../settingsView.jsx"));
});

describe("paleta de actividades en Ajustes", () => {
  it("muestra las cinco paletas y marca la seleccionada", () => {
    const html = renderToStaticMarkup(
      React.createElement(SettingsView, {
        theme: "light",
        setTheme: () => {},
        activityPalette: 3,
        onActivityPaletteChange: () => {},
        profile: { username: "ana", base: "MAD", airline: "Iberia" },
        setProfile: () => {},
        schedule: {},
      }),
    );

    const document = new JSDOM(html).window.document;
    const selector = document.querySelector('[role="group"][aria-label="Selector de paleta de actividades"]');
    const swatches = selector.querySelector('[role="img"]');
    const arrowButtons = [...selector.querySelectorAll("button")];

    expect(html).toContain("Colores de actividades");
    expect(html).not.toContain("Crea un PIN de 8 dígitos para tu calendario público");
    expect(document.querySelector("details")).toBeNull();
    expect(selector).toBeTruthy();
    expect(selector.parentElement.className).toContain("lg:flex-row");
    expect(selector.className).toContain("self-center");
    expect(selector.className).toContain("lg:self-auto");
    expect(selector.parentElement.lastElementChild).toBe(selector);
    expect(swatches.querySelectorAll('[style*="background-color"]')).toHaveLength(5);
    expect(arrowButtons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Paleta anterior",
      "Paleta siguiente",
    ]);
    expect(selector.textContent.trim()).toBe("");
    expect(swatches.innerHTML).toContain("#fefae0");
  });

  it("cicla las paletas con los botones y las flechas del teclado", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const onPaletteChange = vi.fn().mockResolvedValue(undefined);

    await act(async () => {
      root.render(
        React.createElement(SettingsView, {
          theme: "light",
          setTheme: () => {},
          activityPalette: 0,
          onActivityPaletteChange: onPaletteChange,
          profile: { username: "ana", base: "MAD", airline: "Iberia" },
          setProfile: () => {},
          schedule: {},
        }),
      );
    });

    const nextButton = container.querySelector('button[aria-label="Paleta siguiente"]');
    await act(async () => {
      nextButton.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    expect(onPaletteChange).toHaveBeenNthCalledWith(1, 1);

    const selector = container.querySelector('[role="group"][aria-label="Selector de paleta de actividades"]');
    await act(async () => {
      selector.dispatchEvent(new dom.window.KeyboardEvent("keydown", {
        key: "ArrowLeft",
        bubbles: true,
      }));
    });
    expect(onPaletteChange).toHaveBeenNthCalledWith(2, 4);

    await act(async () => root.unmount());
    container.remove();
  });
});
