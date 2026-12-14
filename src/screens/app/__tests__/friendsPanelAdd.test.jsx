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
