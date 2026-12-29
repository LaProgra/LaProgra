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
let root;
let result;

beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "test-key");
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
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

describe("agendas de meses visibles adyacentes", () => {
  it("carga todos los meses visibles y combina eventos sin duplicados", async () => {
    loadFriendSchedule
      .mockResolvedValueOnce([{ id: "friend", username: "Alba", events: [{ id: "prev" }] }])
      .mockResolvedValueOnce([{ id: "friend", username: "Alba", events: [{ id: "current" }] }])
      .mockResolvedValueOnce([{ id: "friend", username: "Alba", events: [{ id: "next" }] }]);

    await React.act(async () => {
      root = createRoot(document.getElementById("root"));
      root.render(React.createElement(Harness, {
        friendIds: ["friend"],
        month: 12,
        year: 2026,
        periods: [
          { month: 11, year: 2026 },
          { month: 12, year: 2026 },
          { month: 1, year: 2027 },
        ],
      }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(loadFriendSchedule.mock.calls).toEqual([
      [["friend"], 11, 2026],
      [["friend"], 12, 2026],
      [["friend"], 1, 2027],
    ]);
    expect(result.scheduleUsers[0].events.map((event) => event.id)).toEqual([
      "prev",
      "current",
      "next",
    ]);
  });
});
