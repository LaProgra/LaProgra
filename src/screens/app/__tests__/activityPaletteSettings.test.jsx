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

    expect(html).toContain("Colores de actividades");
    expect(html).toContain('aria-label="Paleta 5"');
    expect(html).toContain('role="radio" aria-checked="true" aria-label="Paleta 4"');
    expect(html).toContain("#fefae0");
  });
});
