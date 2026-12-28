import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { JSDOM } from "jsdom";

const { loadFriendSchedule } = vi.hoisted(() => ({
  loadFriendSchedule: vi.fn(),
}));

vi.mock("../scheduleService", () => ({
  loadFriendSchedule,
  compareFriendSchedules: vi.fn(() => []),
  groupFriendMatches: vi.fn(() => []),
}));

let React;
let createRoot;
let useFriendSchedules;
let dom;
let root;
let result;

beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "test-key");
  dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
    url: "https://app.test/",
  });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  React = await import("react");
  ({ createRoot } = await import("react-dom/client"));
  ({ useFriendSchedules } = await import("../useFriendSchedules.js"));
});

afterEach(async () => {
  if (root) {
    await React.act(async () => root.unmount());
    root = null;
  }
  result = null;
  loadFriendSchedule.mockReset();
});

function Harness(props) {
  result = useFriendSchedules(props);
  return null;
}

describe("agendas de amistades seleccionadas", () => {
  it("no vuelve a cargar las agendas al recuperar el foco de la pestaña", async () => {
    loadFriendSchedule.mockResolvedValue([
      { id: "friend", username: "Alfonso", events: [] },
    ]);

    await React.act(async () => {
      root = createRoot(document.getElementById("root"));
      root.render(React.createElement(Harness, {
        friendIds: ["friend"],
        month: 12,
        year: 2026,
      }));
      await Promise.resolve();
    });
    expect(result.scheduleUsers[0].events).toEqual([]);
    expect(loadFriendSchedule).toHaveBeenCalledTimes(1);

    await React.act(async () => {
      window.dispatchEvent(new window.Event("focus"));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(loadFriendSchedule).toHaveBeenCalledTimes(1);
    expect(result.scheduleUsers[0].events).toEqual([]);

    await React.act(async () => root.unmount());
    await React.act(async () => {
      root = createRoot(document.getElementById("root"));
      root.render(React.createElement(Harness, {
        friendIds: ["friend"],
        month: 12,
        year: 2026,
      }));
      await Promise.resolve();
    });

    expect(loadFriendSchedule).toHaveBeenCalledTimes(1);
    expect(result.scheduleUsers[0].events).toEqual([]);
  });
});
