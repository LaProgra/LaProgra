import { describe, expect, it } from "vitest";
import {
  getActiveFlightNumber,
  getFlightRadarUrl,
  getNextFlightStatusChange,
} from "../flightStatus.js";

const NOW = Date.parse("2026-12-15T12:00:00.000Z");

const flight = {
  flightNumber: "IB 1234",
  startsAt: "2026-12-15T11:00:00.000Z",
  endsAt: "2026-12-15T13:00:00.000Z",
};

describe("estado de vuelo en curso", () => {
  it("reconoce solo el intervalo activo y normaliza el número", () => {
    expect(getActiveFlightNumber(flight, NOW)).toBe("IB1234");
    expect(getActiveFlightNumber({ ...flight, flightNumber: "7620" }, NOW)).toBe("7620");
    expect(getActiveFlightNumber(flight, Date.parse(flight.startsAt))).toBe("IB1234");
    expect(getActiveFlightNumber(flight, Date.parse(flight.endsAt))).toBe("");
    expect(getActiveFlightNumber(flight, Date.parse(flight.startsAt) - 1)).toBe("");
  });

  it("usa el número de la pierna que está volando, no el de otra pierna", () => {
    const multiLeg = {
      flightNumber: "IB1111",
      startsAt: "2026-12-15T10:00:00.000Z",
      endsAt: "2026-12-15T15:00:00.000Z",
      legs: [
        {
          flightNumber: "IB1111",
          departureAt: "2026-12-15T10:00:00.000Z",
          arrivalAt: "2026-12-15T11:00:00.000Z",
        },
        {
          flightNumber: "IB2222",
          departureAt: "2026-12-15T11:30:00.000Z",
          arrivalAt: "2026-12-15T13:00:00.000Z",
        },
      ],
    };

    expect(getActiveFlightNumber(multiLeg, NOW)).toBe("IB2222");
    expect(getActiveFlightNumber(multiLeg, Date.parse("2026-12-15T11:15:00Z"))).toBe("");
  });

  it("no marca eventos sin horas, sin número de vuelo o situados", () => {
    expect(getActiveFlightNumber({ ...flight, endsAt: null }, NOW)).toBe("");
    expect(getActiveFlightNumber({ ...flight, flightNumber: "" }, NOW)).toBe("");
    expect(getActiveFlightNumber({ ...flight, situated: true }, NOW)).toBe("");
  });

  it("programa la próxima transición de estado sin sondeo periódico", () => {
    expect(getNextFlightStatusChange([flight], Date.parse("2026-12-15T10:00:00Z"))).toBe(
      Date.parse(flight.startsAt),
    );
    expect(getNextFlightStatusChange([flight], NOW)).toBe(Date.parse(flight.endsAt));
    expect(getNextFlightStatusChange([flight], Date.parse(flight.endsAt))).toBeNull();
  });

  it("genera el enlace directo de FlightRadar24", () => {
    expect(getFlightRadarUrl("IB 1234")).toBe("https://www.flightradar24.com/IB1234");
    expect(getFlightRadarUrl("TAXI")).toBe("");
  });
});
