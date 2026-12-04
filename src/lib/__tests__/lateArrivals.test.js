import { describe, expect, it } from "vitest";
import {
  countEarlyDepartures,
  countLateArrivals,
  isEarlyDeparture,
  isLateArrival,
} from "../scheduleMetrics";

// El caso que reportó el usuario: el último vuelo del día 2 llega a las 23:13
// UTC, que en Madrid son las 00:13 del día 3. Ese vuelo es una llegada tarde.

const TZ = "Europe/Madrid";
// Un vuelo de verdad trae salida y llegada. Sin la salida no se puede saber si
// la llegada de madrugada es la cola de un día largo o un vuelo que despegó a
// esa hora, así que se pasan las dos.
const vuelo = (endsAt, startsAt = "2026-12-02T21:50:00.000Z") => ({
  flightNumber: "8535",
  label: "ALG-BCN",
  startsAt,
  endsAt,
});

describe("llegadas tarde", () => {
  it("una llegada pasada la medianoche cuenta como tarde", () => {
    // 23:13 UTC del día 2 = 00:13 del día 3 en Madrid.
    expect(
      isLateArrival(
        vuelo("2026-12-02T23:13:00.000Z", "2026-12-02T21:50:00.000Z"),
        TZ,
      ),
    ).toBe(true);
  });

  it("una llegada antes de medianoche pero tarde también cuenta", () => {
    // 22:30 UTC del día 2 = 23:30 en Madrid.
    expect(isLateArrival(vuelo("2026-12-02T22:30:00.000Z"), TZ)).toBe(true);
  });

  it("una llegada de madrugada pertenece al día anterior", () => {
    // 23:30 UTC del día 2 = 00:30 del día 3 en Madrid.
    // Sale a las 22:10 y aterriza a las 00:30: el día se alargó.
    expect(
      isLateArrival(vuelo("2026-12-02T23:30:00.000Z", "2026-12-02T22:10:00.000Z"), TZ),
    ).toBe(true);
    // Un vuelo que despega y aterriza el mismo día a las 03:00 es un vuelo de
    // madrugada, no una llegada tarde: la salida y la llegada son del día 3.
    expect(
      isLateArrival(vuelo("2026-12-03T02:00:00.000Z", "2026-12-03T00:30:00.000Z"), TZ),
    ).toBe(false);
  });

  it("una llegada antes de las 23:00 no cuenta", () => {
    expect(isLateArrival(vuelo("2026-12-02T20:48:00.000Z"), TZ)).toBe(false);
  });

  it("no cuenta lo que no es un vuelo", () => {
    // Un curso que acaba tarde no es una llegada.
    expect(
      isLateArrival(
        { type: "training", endsAt: "2026-12-02T23:30:00.000Z" },
        TZ,
      ),
    ).toBe(false);
    expect(isLateArrival({ endsAt: "2026-12-02T23:30:00.000Z" }, TZ)).toBe(false);
  });

  it("cuenta el caso real del calendario de diciembre", () => {
    const eventos = {
      2: [
        { flightNumber: "1080", startsAt: "2026-12-02T13:24:00.000Z", endsAt: "2026-12-02T15:26:00.000Z" },
        { flightNumber: "1081", startsAt: "2026-12-02T16:20:00.000Z", endsAt: "2026-12-02T18:23:00.000Z" },
        { flightNumber: "8534", startsAt: "2026-12-02T19:35:00.000Z", endsAt: "2026-12-02T20:48:00.000Z" },
        { flightNumber: "8535", startsAt: "2026-12-02T21:50:00.000Z", endsAt: "2026-12-02T23:13:00.000Z" },
      ],
      3: [
        { flightNumber: "7620", startsAt: "2026-12-03T16:05:00.000Z", endsAt: "2026-12-03T18:20:00.000Z" },
        { flightNumber: "7621", startsAt: "2026-12-03T19:05:00.000Z", endsAt: "2026-12-03T21:15:00.000Z" },
      ],
    };

    expect(countLateArrivals(Object.values(eventos).flat(), TZ)).toBe(1);
  });
});

describe("madrugones", () => {
  const salida = (startsAt) => ({
    flightNumber: "1080",
    label: "BCN-BRU",
    startsAt,
  });

  it("un vuelo antes de las 08:00 cuenta", () => {
    // 05:30 UTC del día 2 = 06:30 en Madrid.
    expect(isEarlyDeparture(salida("2026-12-02T05:30:00.000Z"), TZ)).toBe(true);
  });

  it("un vuelo después de las 08:00 no cuenta", () => {
    // 13:24 UTC = 14:24 en Madrid.
    expect(isEarlyDeparture(salida("2026-12-02T13:24:00.000Z"), TZ)).toBe(false);
  });

  it("un curso a las 07:00 no es un madrugón de vuelo", () => {
    expect(
      isEarlyDeparture(
        { type: "training", startsAt: "2026-12-02T06:00:00.000Z" },
        TZ,
      ),
    ).toBe(false);
  });

  it("cuenta los vuelos del calendario de diciembre", () => {
    // Ninguno sale antes de las 08:00: el 1080 sale a las 14:24 en Madrid.
    const eventos = [
      { flightNumber: "1080", startsAt: "2026-12-02T13:24:00.000Z" },
      { flightNumber: "7620", startsAt: "2026-12-03T16:05:00.000Z" },
    ];
    expect(countEarlyDepartures(eventos, TZ)).toBe(0);
  });
});
