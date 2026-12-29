import { JSDOM } from "jsdom";
import { beforeAll, describe, expect, it, vi } from "vitest";

let React;
let renderToStaticMarkup;
let SettingsView;

beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "test-key");
  const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "https://app.test/",
  });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  React = await import("react");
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
    const details = document.querySelector("details");
    const summary = details.querySelector("summary");
    const options = [...details.querySelectorAll('[role="radio"]')];

    expect(html).toContain("Colores de actividades");
    expect(details).toBeTruthy();
    expect(summary.textContent.trim()).toBe("");
    expect(summary.querySelectorAll('[style*="background-color"]').length).toBe(5);
    expect(options).toHaveLength(5);
    expect(options.every((option) => option.textContent.trim() === "")).toBe(true);
    expect(options[3].getAttribute("aria-checked")).toBe("true");
    expect(options[3].getAttribute("aria-label")).toBe("Paleta 4");
    expect(options[3].innerHTML).toContain("#fefae0");
  });
});
