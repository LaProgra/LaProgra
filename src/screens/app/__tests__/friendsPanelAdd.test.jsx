import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const services = vi.hoisted(() => ({
  loadFriendships: vi.fn(),
  removeFriend: vi.fn(),
  respondToFriendRequest: vi.fn(),
  cancelFriendRequest: vi.fn(),
  searchProfiles: vi.fn(),
  sendFriendRequest: vi.fn(),
}));

vi.mock("../../../lib/scheduleService.js", () => services);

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

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { FriendsPanel } = await import("../compareView.jsx");

describe("el panel de Amigos", () => {
  let container;
  let root;

  beforeEach(async () => {
    services.loadFriendships.mockResolvedValue({ friends: [], received: [], sent: [] });
    services.searchProfiles.mockResolvedValue([]);
    services.removeFriend.mockResolvedValue(undefined);
    services.respondToFriendRequest.mockResolvedValue(undefined);
    services.cancelFriendRequest.mockResolvedValue(undefined);
    services.sendFriendRequest.mockResolvedValue(undefined);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("permite elegir el color de las actividades de una amistad desde su menú", async () => {
    services.loadFriendships.mockResolvedValue({
      friends: [{ id: "f1", username: "ana", base: "MAD" }],
      received: [],
      sent: [],
    });
    const onColorChange = vi.fn().mockResolvedValue(undefined);

    await act(async () => {
      root.render(
        React.createElement(FriendsPanel, {
          profile: { username: "yo" },
          friendActivityColors: {},
          onFriendActivityColorChange: onColorChange,
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const menuButton = container.querySelector('button[aria-label="Más opciones de @ana"]');
    await act(async () => {
      menuButton.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    const colorMenuItem = [...container.querySelectorAll('[role="menuitem"]')].find((item) =>
      item.textContent.includes("Color de sus actividades"),
    );
    expect(colorMenuItem).toBeTruthy();

    await act(async () => {
      colorMenuItem.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    const colorInput = container.querySelector('input[type="color"]');
    expect(colorInput).toBeTruthy();
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(
      colorInput,
      "#123abc",
    );
    await act(async () => {
      colorInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      colorInput.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
      await Promise.resolve();
    });
    expect(onColorChange).toHaveBeenCalledWith("f1", "#123abc");
  });

  it("pinta las iniciales del amigo con su color personalizado", async () => {
    services.loadFriendships.mockResolvedValue({
      friends: [{ id: "f1", username: "ana", base: "MAD" }],
      received: [],
      sent: [],
    });

    await act(async () => {
      root.render(
        React.createElement(FriendsPanel, {
          profile: { username: "yo" },
          friendActivityColors: { f1: "#123abc" },
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const avatar = [...container.querySelectorAll("span")].find(
      (element) => element.textContent === "AN" && element.getAttribute("aria-hidden") === "true",
    );
    expect(avatar).toBeTruthy();
    expect(avatar.style.backgroundColor).toBe("rgb(18, 58, 188)");

    const username = [...container.querySelectorAll("span")].find(
      (element) => element.textContent.trim() === "@ana",
    );
    expect(username?.className).toContain("dark:text-white");
  });

  it("abre el modal de añadir amistad sin provocar un error de render", async () => {
    await act(async () => {
      root.render(
        React.createElement(FriendsPanel, {
          profile: { username: "yo" },
          onBack: () => {},
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const addButton = container.querySelector('button[aria-label="Añadir amistad"]');
    expect(addButton).toBeTruthy();

    await act(async () => {
      addButton.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });

    const dialog = document.body.querySelector(
      '[role="dialog"][aria-labelledby="add-friend-title"]',
    );
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain("Añadir amistad");
    expect(dialog.querySelector('input[placeholder="@usuario"]')).toBeTruthy();
  });
});
