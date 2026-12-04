import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { flightSegments, isUsableSegment } from "../flightSegments";

// El resumen contaba vuelos con "event.flightNumber && getEventRoute(event)":
// un evento, un vuelo, leyendo el label. Ahora cuenta tramos. Este test fija
// las dos cosas: que el módulo da el número correcto y que el resumen lo usa.
const raiz = new URL("../../../", import.meta.url);
const summary = readFileSync(new URL("src/screens/app/summaryView.jsx", raiz), "utf8");

describe("el resumen cuenta vuelos por tramo", () => {
  it("usa flightSegments y no getEventRoute", () => {
    expect(summary).toContain("flightSegments(");
    expect(summary).not.toContain("getEventRoute");
  });

  it("un evento de dos tramos aporta dos vuelos al resumen", () => {
    // Lo que el resumen hace ahora con cada evento.
    const evento = {
      label: "MAD-BCN-MAD",
      legs: [
        { sequence: 1, originIata: "MAD", destinationIata: "BCN", departureAt: "2026-09-01T06:00:00Z", arrivalAt: "2026-09-01T07:00:00Z" },
        { sequence: 2, originIata: "BCN", destinationIata: "MAD", departureAt: "2026-09-01T09:00:00Z", arrivalAt: "2026-09-01T10:00:00Z" },
      ],
    };
    const vuelos = [evento]
      .flatMap((e) => flightSegments(e).map((segment) => ({ ...segment, event: e })))
      .filter(isUsableSegment);

    expect(vuelos).toHaveLength(2);
    expect(new Set(vuelos.map((v) => v.destinationIata))).toEqual(new Set(["BCN", "MAD"]));
  });

  it("hay una sola definición de vuelo en la app", () => {
    // scheduleService ya no puede tener su propia copia.
    const servicio = readFileSync(new URL("src/lib/scheduleService.js", raiz), "utf8");
    expect(servicio).toContain('from "./flightSegments"');
    expect(servicio).not.toContain("function flightSegments(event)");
  });
});
