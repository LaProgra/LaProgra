import { JSDOM } from "jsdom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../app/calendarView.jsx", async () => {
  const React = await import("react");
  return {
    CalendarView: (props) =>
      React.createElement(
        "section",
        { "data-testid": "calendar", "data-theme": props.theme },
        React.createElement(
          "output",
          { "data-testid": "period" },
          `${props.schedule.period.year}-${props.schedule.period.month}`,
        ),
        React.createElement(
          "output",
          { "data-testid": "event-days" },
          Object.keys(props.schedule.events).join(","),
        ),
        React.createElement(
          "output",
          { "data-testid": "hours-visible" },
          String(props.showSlabTimes),
        ),
        React.createElement(
          "output",
          { "data-testid": "read-only" },
          String(props.readOnly),
        ),
        React.createElement(
          "button",
          {
            type: "button",
            onClick: () => {
              const { month, year } = props.schedule.period;
              const next = new Date(year, month - 2, 1);
              props.onPeriodChange({ month: next.getMonth() + 1, year: next.getFullYear() });
            },
          },
          "Mes anterior",
        ),
      ),
  };
});

vi.mock("../app/summaryView.jsx", async () => {
  const React = await import("react");
  return {
    SummaryView: (props) =>
      React.createElement(
        "section",
        { "data-testid": "public-summary" },
        `${props.schedulePeriod.year}-${props.schedulePeriod.month}`,
      ),
  };
});

vi.mock("../../importers", () => ({
  getAirportTimeZone: (iata) => {
    if (!iata) throw new Error("Se necesita el IATA base");
    return "UTC";
  },
}));

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "https://app.test/user/ana",
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Element = dom.window.Element;
globalThis.Node = dom.window.Node;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let React;
let act;
let createRoot;
let PublicCalendar;

beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
  React = await import("react");
  ({ act } = React);
  ({ createRoot } = await import("react-dom/client"));
  ({ PublicCalendar } = await import("../publicCalendar.jsx"));
});

describe("calendario público", () => {
  let container;
  let root;
  let fetchMock;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-02-12T12:00:00.000Z"));
    fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        timeZone: "UTC",
        profile: { username: "ana", base: "MAD" },
        events: [
          { id: "february", day: 4, month: 2, year: 2027 },
          { id: "march", day: 9, month: 3, year: 2027 },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("oculta el PIN por defecto y permite mostrarlo u ocultarlo", async () => {
    await act(async () => root.render(React.createElement(PublicCalendar, { username: "ana" })));
    const pinInput = container.querySelector('input[aria-label="PIN"]');
    expect(pinInput.type).toBe("password");

    const showButton = container.querySelector('button[aria-label="Mostrar PIN"]');
    await act(async () => showButton.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })));
    expect(pinInput.type).toBe("text");
    expect(container.querySelector('button[aria-label="Ocultar PIN"]')).toBeTruthy();

    await act(async () => container.querySelector('button[aria-label="Ocultar PIN"]').dispatchEvent(
      new dom.window.MouseEvent("click", { bubbles: true }),
    ));
    expect(pinInput.type).toBe("password");
  });

  it("ofrece solo navegación y acciones públicas después de validar el PIN", async () => {
    await act(async () => root.render(React.createElement(PublicCalendar, { username: "ana" })));
    const pinInput = container.querySelector('input[aria-label="PIN"]');
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(pinInput, "12345678");
    await act(async () => {
      pinInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      pinInput.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
      container.querySelector("form").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="read-only"]').textContent).toBe("true");
    expect(container.querySelector('[aria-label="Navegación del calendario público"]')).toBeTruthy();
    const forbidden = /crear|amigos|ajustes|cerrar sesi[oó]n/i;
    const hasForbiddenAction = () =>
      [...container.querySelectorAll("button")].some((button) =>
        forbidden.test(`${button.textContent} ${button.getAttribute("aria-label") || ""}`),
      );
    expect(hasForbiddenAction()).toBe(false);

    await act(async () => {
      container.querySelector('[aria-label="Acciones del calendario público"]').click();
    });
    expect(container.textContent).toContain("Descargar PDF");
    expect(container.textContent).toContain("Horarios");
    expect(container.querySelector('[data-testid="calendar"]').dataset.theme).toBe("light");
    expect(hasForbiddenAction()).toBe(false);

    await act(async () => {
      container.querySelector('[aria-label="Cambiar a modo oscuro"]').click();
    });
    expect(container.querySelector('[data-testid="calendar"]').dataset.theme).toBe("dark");
    expect(container.querySelector(".dark")).toBeTruthy();
    expect(container.querySelector('[aria-label="Navegación del calendario público"]').className).toContain("dark:bg-[#14171A]/90");
    expect(container.querySelector('[aria-label="Cambiar a modo claro"]')).toBeTruthy();
    await act(async () => {
      container.querySelector('[aria-label="Cambiar a modo claro"]').click();
    });
    expect(container.querySelector('[data-testid="calendar"]').dataset.theme).toBe("light");

    const downloaded = vi.fn();
    window.addEventListener("calendar:download", downloaded, { once: true });
    await act(async () => {
      [...container.querySelectorAll("button")].find((button) => button.textContent.includes("Descargar PDF")).click();
    });
    expect(downloaded).toHaveBeenCalledOnce();

    await act(async () => {
      container.querySelector('[aria-label="Acciones del calendario público"]').click();
    });
    await act(async () => {
      [...container.querySelectorAll("button")].find((button) => button.textContent.includes("Horarios")).click();
    });
    expect(container.querySelector('[data-testid="hours-visible"]').textContent).toBe("true");
    expect(container.querySelector('[role="status"]')).toBeTruthy();

    await act(async () => {
      container.querySelector('[aria-label="Abrir resumen público"]').click();
    });
    expect(container.querySelector('[data-testid="public-summary"]')).toBeTruthy();
    expect(hasForbiddenAction()).toBe(false);
    await act(async () => {
      container.querySelector('[aria-label="Volver al calendario"]').click();
    });
    expect(container.querySelector('[data-testid="calendar"]')).toBeTruthy();
  });

  it("muestra el mes actual y permite cambiar meses al abrir el calendario", async () => {
    await act(async () => root.render(React.createElement(PublicCalendar, { username: "ana" })));
    const pinInput = container.querySelector('input[aria-label="PIN"]');
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(pinInput, "12345678");
    await act(async () => {
      pinInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      pinInput.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });

    await act(async () => {
      container.querySelector("form").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://test.supabase.co/functions/v1/public-calendar",
      expect.objectContaining({ method: "POST" }),
    );
    expect(container.querySelector('[data-testid="period"]').textContent).toBe("2027-2");
    expect(container.querySelector('[data-testid="event-days"]').textContent).toBe("4,9");

    await act(async () => {
      container.querySelector("button").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="period"]').textContent).toBe("2027-1");
  });
});
