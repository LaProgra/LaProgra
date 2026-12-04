import { describe, expect, it } from "vitest";
import { flightSegments, flightSegmentsOf, isUsableSegment } from "../flightSegments";

// Hay una sola definición de "vuelo" en la app: la de este módulo.
// Antes había dos (scheduleService y el resumen) y podían dar números
// distintos para la misma persona.
describe("flightSegments", () => {
  it("usa las piernas cuando existen", () => {
    const event = {
      label: "IB1",
      flightNumber: "IB1",
      legs: [
        { sequence: 1, flightNumber: "IB1", originIata: "MAD", destinationIata: "BCN", departureAt: "2026-09-01T06:00:00Z", arrivalAt: "2026-09-01T07:00:00Z" },
      ],
    };

    const segments = flightSegments(event);
    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({ originIata: "MAD", destinationIata: "BCN", route: "MAD-BCN" });
  });

  it("un evento con dos tramos da dos vuelos", () => {
    // El caso del punto 4: antes el resumen contaba un evento y perdía la vuelta.
    const event = {
      label: "MAD-BCN-MAD",
      legs: [
        { sequence: 1, originIata: "MAD", destinationIata: "BCN", departureAt: "2026-09-01T06:00:00Z", arrivalAt: "2026-09-01T07:00:00Z" },
        { sequence: 2, originIata: "BCN", destinationIata: "MAD", departureAt: "2026-09-01T09:00:00Z", arrivalAt: "2026-09-01T10:00:00Z" },
      ],
    };

    const segments = flightSegments(event);
    expect(segments).toHaveLength(2);
    expect(segments.map((s) => s.route)).toEqual(["MAD-BCN", "BCN-MAD"]);
  });

  it("ordena las piernas por sequence, aunque lleguen desordenadas", () => {
    const event = {
      legs: [
        { sequence: 2, originIata: "BCN", destinationIata: "MAD", departureAt: "2026-09-01T09:00:00Z", arrivalAt: "2026-09-01T10:00:00Z" },
        { sequence: 1, originIata: "MAD", destinationIata: "BCN", departureAt: "2026-09-01T06:00:00Z", arrivalAt: "2026-09-01T07:00:00Z" },
      ],
    };
    expect(flightSegments(event).map((s) => s.route)).toEqual(["MAD-BCN", "BCN-MAD"]);
  });

  it("sin piernas, recurre al label", () => {
    const event = {
      label: "MAD-LHR",
      flightNumber: "IB3160",
      startsAt: "2026-09-02T06:00:00Z",
      endsAt: "2026-09-02T09:00:00Z",
    };
    const segments = flightSegments(event);
    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({ originIata: "MAD", destinationIata: "LHR", flightNumber: "IB3160" });
  });

  it("sin piernas ni ruta no es un vuelo", () => {
    expect(flightSegments({ label: "VACACIONES", type: "rest" })).toEqual([]);
    expect(flightSegments({ label: "MAD-LHR" })).toEqual([]); // sin horas
    expect(flightSegments({ label: "MAD-LHR", flightNumber: "IB1" })).toEqual([]);
    expect(flightSegments(null)).toEqual([]);
  });

  it("ignora piernas sin horas: no se pueden usar para calcular", () => {
    const event = {
      legs: [
        { sequence: 1, originIata: "MAD", destinationIata: "BCN", departureAt: null, arrivalAt: null },
        { sequence: 2, originIata: "BCN", destinationIata: "MAD", departureAt: "2026-09-01T09:00:00Z", arrivalAt: "2026-09-01T10:00:00Z" },
      ],
    };
    const segments = flightSegments(event);
    expect(segments).toHaveLength(1);
    expect(segments[0].route).toBe("BCN-MAD");
  });

  it("completa el número de vuelo con el del evento si la pierna no lo trae", () => {
    const event = {
      flightNumber: "IB3160",
      legs: [{ sequence: 1, originIata: "MAD", destinationIata: "LHR", departureAt: "2026-09-02T06:00:00Z", arrivalAt: "2026-09-02T09:00:00Z" }],
    };
    expect(flightSegments(event)[0].flightNumber).toBe("IB3160");
  });
});

describe("isUsableSegment", () => {
  it("exige horas válidas y llegada posterior a la salida", () => {
    expect(isUsableSegment({ departureAt: 0, arrivalAt: 1000 })).toBe(true);
    expect(isUsableSegment({ departureAt: 1000, arrivalAt: 1000 })).toBe(false);
    expect(isUsableSegment({ departureAt: null, arrivalAt: 1000 })).toBe(false);
    expect(isUsableSegment(null)).toBe(false);
  });
});

describe("flightSegmentsOf", () => {
  it("aplana varios eventos y conserva la referencia al evento", () => {
    const a = { label: "MAD-BCN", flightNumber: "IB1", startsAt: "2026-09-01T06:00:00Z", endsAt: "2026-09-01T07:00:00Z" };
    const b = { label: "V", type: "rest" };
    const c = { label: "BCN-MAD", flightNumber: "IB2", startsAt: "2026-09-02T06:00:00Z", endsAt: "2026-09-02T07:00:00Z" };

    const segments = flightSegmentsOf([a, b, c]);
    expect(segments).toHaveLength(2);
    expect(segments[0].event).toBe(a);
    expect(segments[1].event).toBe(c);
  });
});
