import { JSDOM } from "jsdom";
import { beforeAll, describe, expect, it } from "vitest";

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
    expect(html).toContain('title="MAD-RVN"');
  });
});
