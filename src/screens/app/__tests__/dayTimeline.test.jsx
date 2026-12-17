import { JSDOM } from "jsdom";
import { beforeAll, describe, expect, it, vi } from "vitest";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "https://app.test/",
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Element = dom.window.Element;
globalThis.Node = dom.window.Node;
globalThis.SVGElement = dom.window.SVGElement;
globalThis.getComputedStyle = dom.window.getComputedStyle;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let React;
let renderToStaticMarkup;
let DayTimeline;

beforeAll(async () => {
  React = await import("react");
  ({ renderToStaticMarkup } = await import("react-dom/server"));
  ({ DayTimeline } = await import("../dayTimeline.jsx"));
});

describe("coincidencias de un subconjunto del grupo", () => {
  it("solo pinta el día libre en las filas de Bea y Pablo, no en la de quien vuela", () => {
    const html = renderToStaticMarkup(
      React.createElement(DayTimeline, {
        year: 2026,
        month: 12,
        day: 10,
        timeZone: "Europe/Madrid",
        users: [
          {
            id: "me",
            username: "Tú",
            events: [
              {
                id: "vuelo",
                label: "MAD-RVN",
                startsAt: "2026-12-10T10:00:00.000Z",
                endsAt: "2026-12-10T12:00:00.000Z",
              },
            ],
          },
          { id: "bea", username: "Bea", events: [] },
          { id: "pablo", username: "Pablo", events: [] },
        ],
        groups: [
          {
            key: "dayoff-2026-12-10",
            date: "2026-12-10",
            locationType: "dayoff",
            day: 10,
            matches: [
              {
                day: 10,
                participants: [
                  { id: "bea", username: "Bea" },
                  { id: "pablo", username: "Pablo" },
                ],
              },
            ],
          },
        ],
        colorFor: () => ({ solid: "#176BFF" }),
        onClose: () => {},
      }),
    );

    expect(html.match(/aria-label="Día libre de 00:00 a 00:00"/g)).toHaveLength(2);
    const parsed = new dom.window.DOMParser().parseFromString(html, "text/html");
    const activityBlock = parsed.querySelector('button[aria-label="Actividad: MAD-RVN"]');
    expect(activityBlock.textContent).toBe("");
    expect(activityBlock.hasAttribute("title")).toBe(false);
  });

  it("muestra la zona elegida en el descriptor y cierra al pulsar fuera", async () => {
    const { createRoot } = await import("react-dom/client");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const onClose = vi.fn();

    await React.act(async () => {
      root.render(
        React.createElement(DayTimeline, {
          year: 2026,
          month: 12,
          day: 10,
          timeZone: "Europe/Madrid",
          timeZoneLabel: "Horario de Madrid (UTC +1)",
          users: [
            { id: "me", username: "Tú", events: [] },
            { id: "bea", username: "Bea", events: [] },
            { id: "pablo", username: "Pablo", events: [] },
          ],
          groups: [
            {
              key: "dayoff-grupo",
              date: "2026-12-10",
              locationType: "dayoff",
              day: 10,
              matches: [
                {
                  day: 10,
                  participants: [
                    { id: "me", username: "Tú" },
                    { id: "bea", username: "Bea" },
                    { id: "pablo", username: "Pablo" },
                  ],
                },
              ],
            },
          ],
          colorFor: () => ({ solid: "#176BFF" }),
          onClose,
        }),
      );
    });

    const coincidencia = container.querySelector(
      'button[aria-label="Día libre de 00:00 a 00:00"]',
    );
    await React.act(async () => coincidencia.click());
    expect(container.textContent).toContain("Horario de Madrid (UTC +1)");

    const titulo = container.querySelector("#day-timeline-title");
    await React.act(async () => {
      titulo.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
    });
    expect(container.textContent).not.toContain("Horario de Madrid (UTC +1)");
    expect(onClose).not.toHaveBeenCalled();

    await React.act(async () => coincidencia.click());
    expect(container.textContent).toContain("Horario de Madrid (UTC +1)");
    const fondo = container.querySelector(".fixed.inset-0");
    await React.act(async () => {
      fondo.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    await React.act(async () => root.unmount());
    container.remove();
  });
});
