import { describe, expect, it, vi } from "vitest";

// scheduleService importa el cliente de Supabase al cargarse y sin las
// variables VITE_* lanza. buildAirportPresence es una función pura, así que
// basta con un mock vacío.
vi.mock("../supabaseClient", () => ({ supabase: {} }));

const { buildAirportPresence } = await import("../scheduleService");

// La firma es un acto presencial en el aeropuerto del que sale el vuelo.
// Antes se consultaba una columna `firma_airport_iata` que nadie rellenaba;
// se retiró en la migración 20261204000000.

const vuelo = {
  day: 4, month: 9, year: 2026,
  label: "MAD-BER", flightNumber: "IB781", type: "duty",
  startsAt: "2026-09-04T05:30:00.000Z",
  endsAt: "2026-09-04T08:35:00.000Z",
  firmaAt: "2026-09-04T04:25:00.000Z",
  legs: [{
    sequence: 1, flightNumber: "IB781", originIata: "MAD", destinationIata: "BER",
    departureAt: "2026-09-04T05:30:00.000Z", arrivalAt: "2026-09-04T08:35:00.000Z",
  }],
};

describe("buildAirportPresence con pierna", () => {
  it("ubica la firma en el origen de la pierna", () => {
    const firma = buildAirportPresence(vuelo).find((p) => p.kind === "firma");

    expect(firma).toBeDefined();
    expect(firma.airportIata).toBe("MAD");
    expect(firma.startAt).toBe(new Date("2026-09-04T04:25:00.000Z").getTime());
    expect(firma.endAt).toBe(new Date("2026-09-04T05:30:00.000Z").getTime());
  });

  it("no se inventa el aeropuerto aunque el evento traiga un campo antiguo", () => {
    // Un evento viejo en memoria con firmaAirportIata no debe afectar: ese
    // campo ya no se lee en ningún sitio.
    const firma = buildAirportPresence({
      ...vuelo,
      firmaAirportIata: "BCN",
    }).find((p) => p.kind === "firma");

    expect(firma.airportIata).toBe("MAD");
  });

  it("sin firma, la presencia es de salida a la hora del vuelo", () => {
    const sinFirma = { ...vuelo, firmaAt: null };
    const presencias = buildAirportPresence(sinFirma);

    expect(presencias.some((p) => p.kind === "firma")).toBe(false);
    expect(presencias.find((p) => p.kind === "departure")).toMatchObject({
      airportIata: "MAD",
    });
  });
});

describe("buildAirportPresence sin pierna (eventos antiguos o de otras fuentes)", () => {
  it("usa el origen del label para la firma", () => {
    const sinPierna = { ...vuelo, legs: [] };
    const firma = buildAirportPresence(sinPierna).find((p) => p.kind === "firma");

    expect(firma.airportIata).toBe("MAD");
  });

  it("cae en la base para eventos sin ruta, como un evento de firma suelto", () => {
    // Documenta el hueco conocido: "Firma 06:25 Pairing 3576" no dice
    // aeropuerto, así que se asume la base. Con Iberia da igual (MAD y BCN
    // comparten hora) pero con Vueling en otra ciudad sería impreciso.
    const firmas = buildAirportPresence(
      {
        day: 4, month: 9, year: 2026, label: "FIRMA", flightNumber: "",
        type: "duty", startsAt: "2026-09-04T04:25:00.000Z",
        endsAt: "2026-09-04T05:25:00.000Z", firmaAt: null, legs: [],
      },
      0,
      { baseIata: "MAD" },
    );

    expect(firmas).toHaveLength(1);
    expect(firmas[0]).toMatchObject({ kind: "base", airportIata: "MAD" });
  });
});
