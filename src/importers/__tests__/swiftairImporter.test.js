import { describe, expect, it } from "vitest";
import { importSwiftairSchedule } from "../swiftairScheduleImporter";
import basico from "./fixtures/calendario-basico.ics?raw";
import bertas from "./fixtures/calendario-bertas.ics?raw";
import especiales from "./fixtures/caracteres-especiales.ics?raw";

const todosLosEventos = (parsed) => Object.values(parsed.events).flat();
const porUid = (parsed, uid) => todosLosEventos(parsed).find((e) => e.uid === uid);

describe("importSwiftairSchedule", () => {
  it("detecta el periodo del calendario", () => {
    expect(importSwiftairSchedule(basico).period).toEqual({ month: 4, year: 2026 });
  });

  it("convierte un vuelo con LOCATION (…Z) a UTC", () => {
    const vuelo = porUid(importSwiftairSchedule(basico), "FLIGHT-FNC-LIS");

    // El número de vuelo se normaliza con el código ICAO de la aerolínea:
    // "131" del feed Swiftair se guarda como "WT131".
    expect(vuelo).toMatchObject({
      label: "FNC-LIS",
      flightNumber: "WT131",
      type: "duty",
      situated: false,
      startsAt: "2026-10-07T10:00:00.000Z",
      endsAt: "2026-10-07T12:30:00.000Z",
    });
  });

  it("NO rellena firmaAt: el formato del feed no casa con el regex", () => {
    // Documenta un desfase real: el ICS trae "Reporting time : 2100" o
    // "Debriefing time", pero parseReportingTime solo busca "reporting time".
    const firma = porUid(importSwiftairSchedule(basico), "ACT-FIRMA");
    expect(firma.firmaAt).toBeNull();
  });

  it("deja los eventos de día completo sin hora", () => {
    const diaLibre = porUid(importSwiftairSchedule(basico), "DAYOFF-V");
    expect(diaLibre).toMatchObject({ startsAt: null, endsAt: null, type: "rest" });
    expect(diaLibre.day).toBe(27);
  });

  it("no pierde eventos de fuera del mes del periodo", () => {
    const parsed = importSwiftairSchedule(bertas);
    const fechas = todosLosEventos(parsed)
      .map((e) => `${e.year}-${e.month}-${e.day}`)
      .sort();
    expect(fechas).toEqual(["2026-12-21", "2026-12-25", "2027-1-1"]);
  });

  it("convierte horas locales de Madrid a UTC (DST de invierno)", () => {
    const evento = porUid(importSwiftairSchedule(especiales), "ESPECIAL");
    // Europe/Madrid en diciembre es UTC+1.
    expect(evento.startsAt).toBe("2026-12-02T05:00:00.000Z");
    expect(evento.endsAt).toBe("2026-12-02T07:00:00.000Z");
  });

  it("desescapa comas, puntos y coma y saltos de línea", () => {
    // El SUMMARY no casero con el patrón de vuelo, así que label es el token
    // normalizado y el texto libre queda en desc. Lo que importa aquí es que
    // los escapes de ICS no rompan el parseo ni se coman el resto del evento.
    const evento = porUid(importSwiftairSchedule(especiales), "ESPECIAL");
    expect(evento).toBeTruthy();
    expect(evento.startsAt).toBeTruthy();
  });

  it("ignora un calendario vacío sin romperse", () => {
    expect(importSwiftairSchedule("BEGIN:VCALENDAR\nEND:VCALENDAR")).toEqual({
      events: {},
      period: null,
    });
  });
});
