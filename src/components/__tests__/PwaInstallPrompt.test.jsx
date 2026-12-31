import { JSDOM } from "jsdom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "https://app.test/user/ana",
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Element = dom.window.Element;
globalThis.Node = dom.window.Node;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let React;
let act;
let createRoot;
let PwaInstallPrompt;

beforeAll(async () => {
  React = await import("react");
  ({ act } = React);
  ({ createRoot } = await import("react-dom/client"));
  ({ PwaInstallPrompt } = await import("../PwaInstallPrompt.jsx"));
});

describe("instalación de LaProgra en el móvil", () => {
  let container;
  let root;

  beforeEach(() => {
    window.localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("usa el aviso de instalación del navegador y recuerda la ruta pública", async () => {
    const prompt = vi.fn().mockResolvedValue(undefined);
    const installEvent = new dom.window.Event("beforeinstallprompt", {
      cancelable: true,
    });
    installEvent.prompt = prompt;
    installEvent.userChoice = Promise.resolve({ outcome: "accepted" });
    window.dispatchEvent(installEvent);

    await act(async () => {
      root.render(
        React.createElement(PwaInstallPrompt, {
          theme: "light",
          publicStartPath: "/user/ana",
          aboveBottomNav: true,
        }),
      );
    });

    const installButton = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Instalar",
    );
    expect(installButton).toBeTruthy();
    expect(container.querySelector("aside").className).toContain("lg:hidden");

    await act(async () => installButton.click());
    expect(prompt).toHaveBeenCalledOnce();
    expect(window.localStorage.getItem("laprograma-pwa-public-start")).toBe("/user/ana");
  });

  it("explica cómo añadirla desde Safari en iPhone", async () => {
    Object.defineProperty(window.navigator, "userAgent", {
      configurable: true,
      value: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
    });

    await act(async () => {
      root.render(
        React.createElement(PwaInstallPrompt, {
          theme: "dark",
          publicStartPath: "/user/ana",
        }),
      );
    });

    const howButton = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Cómo",
    );
    expect(howButton).toBeTruthy();
    await act(async () => howButton.click());

    expect(container.querySelector('[role="dialog"]')?.textContent).toContain(
      "Añadir a pantalla de inicio",
    );
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Safari");
    expect(window.localStorage.getItem("laprograma-pwa-public-start")).toBe("/user/ana");
  });
});
