import { JSDOM } from "jsdom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "https://app.test/",
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Element = dom.window.Element;
globalThis.Node = dom.window.Node;
globalThis.SVGElement = dom.window.SVGElement;
globalThis.MutationObserver = dom.window.MutationObserver;
globalThis.getComputedStyle = dom.window.getComputedStyle;
globalThis.requestAnimationFrame = (callback) => setTimeout(callback, 0);
globalThis.cancelAnimationFrame = () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse("2026-12-15T12:00:00.000Z");
const flight = {
  id: "flight-1",
  day: 15,
  month: 12,
  year: 2026,
  label: "MAD-BCN",
  desc: "Madrid - Barcelona",
  flightNumber: "IB1234",
  startsAt: "2026-12-15T11:00:00.000Z",
  endsAt: "2026-12-15T13:00:00.000Z",
  type: "duty",
  legs: [
    {
      sequence: 1,
      flightNumber: "IB1234",
      originIata: "MAD",
      destinationIata: "BCN",
      departureAt: "2026-12-15T11:00:00.000Z",
      arrivalAt: "2026-12-15T13:00:00.000Z",
    },
  ],
};

let React;
let act;
let createRoot;
let CalendarView;

beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "test-key");
  React = await import("react");
  ({ act } = React);
  ({ createRoot } = await import("react-dom/client"));
  ({ CalendarView } = await import("../calendarView.jsx"));
});

describe("indicador ¡Volando!", () => {
  let container;
  let root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  async function renderCalendar(options = {}) {
    await act(async () => {
      root.render(
        React.createElement(CalendarView, {
          theme: "light",
          profile: { username: "ana", base: "MAD", displayTimeZone: "UTC" },
          schedule: {
            events: options.friend ? {} : { 15: [flight] },
            period: { month: 12, year: 2026 },
          },
          timeZone: "UTC",
          timeZonePreference: "UTC",
          onPeriodChange: () => {},
          onAddManualEvent: async () => {},
          readOnly: true,
          publicCalendar: true,
          ...(options.friend
            ? {
                friends: [{ id: "friend-1", username: "ana", base: "MAD" }],
                friendIds: ["friend-1"],
                matchUsers: [
                  { id: "friend-1", username: "ana", events: [flight] },
                ],
              }
            : {}),
        }),
      );
    });
  }

  async function openFlightSlab() {
    const slab = [...container.querySelectorAll("button.slab")].find((button) =>
      button.textContent.includes(flight.label),
    );
    expect(slab, "el vuelo debe aparecer como slab").toBeTruthy();
    expect(slab.dataset.inFlight).toBe("true");
    expect(slab.className).toContain("ring-emerald-500");
    await act(async () => {
      slab.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
  }

  it("destaca el vuelo público y abre su seguimiento directo en otra pestaña", async () => {
    await renderCalendar();
    await openFlightSlab();

    const badge = container.querySelector('a[aria-label*="FlightRadar24"]');
    expect(badge?.textContent).toContain("¡Volando!");
    expect(badge.getAttribute("href")).toBe("https://www.flightradar24.com/IB1234");
    expect(badge.getAttribute("target")).toBe("_blank");
    expect(badge.getAttribute("rel")).toContain("noopener");
  });

  it("al consultar el calendario de un amigo conserva el modal habitual y la galleta", async () => {
    await renderCalendar({ friend: true });
    await openFlightSlab();

    expect(container.textContent).toContain("Madrid - Barcelona");
    const badge = container.querySelector('a[aria-label*="FlightRadar24"]');
    expect(badge?.textContent).toContain("¡Volando!");
    expect(badge.getAttribute("href")).toBe("https://www.flightradar24.com/IB1234");
  });
});
