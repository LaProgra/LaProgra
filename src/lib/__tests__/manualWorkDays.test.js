import { describe, expect, it } from "vitest";
import {
  countFreeDays,
  freeDaysOfMonth,
  isWorkEvent,
  manualWorkEvent,
} from "../scheduleAnalysis";
import { WORK_CATEGORIES, isManualWorkEvent, workEventLabel } from "../../data/workCategories";

const TZ = "Europe/Madrid";
const PERIOD = { month: 12, year: 2026 };
const dayOf = (event) => event.day;

describe("categorías de día trabajado", () => {
  it("tiene las seis categorías que pidió el usuario", () => {
    expect(WORK_CATEGORIES.map((category) => category.label)).toEqual([
      "Curso",
      "Vuelo",
      "Posicionamiento por carretera",
      "Posicionamiento por aire",
      "Simulador",
      "Oficina",
    ]);
  });

  it("todos los tipos son distintos", () => {
    const tipos = WORK_CATEGORIES.map((category) => category.type);
    expect(new Set(tipos).size).toBe(tipos.length);
  });
});

describe("manualWorkEvent", () => {
  it("crea un evento de trabajo en el día indicado", () => {
    const event = manualWorkEvent({
      date: { day: 3, month: 12, year: 2026 },
      categoryType: "training",
      timeZone: TZ,
    });

    expect(event).toMatchObject({
      type: "training",
      source: "manual",
      day: 3,
      month: 12,
      year: 2026,
      label: "Curso",
    });
    expect(event.startsAt).toBe("2026-12-03T08:00:00.000Z");
    // 6 horas por defecto para un curso.
    expect(event.endsAt).toBe("2026-12-03T14:00:00.000Z");
  });

  it("respeta la hora y la duración que se le pasen", () => {
    const event = manualWorkEvent({
      date: { day: 10, month: 12, year: 2026 },
      categoryType: "office",
      timeZone: TZ,
      time: "14:30",
      hours: 3,
      desc: "Inventario",
    });

    expect(event.startsAt).toBe("2026-12-10T13:30:00.000Z");
    expect(event.endsAt).toBe("2026-12-10T16:30:00.000Z");
    expect(event.desc).toBe("Inventario");
  });

  it("un vuelo sin duración es un evento puntual, no un día entero", () => {
    const event = manualWorkEvent({
      date: { day: 5, month: 12, year: 2026 },
      categoryType: "flight",
      timeZone: TZ,
      hours: null,
    });

    expect(event.type).toBe("flight");
    expect(event.endsAt).toBe(event.startsAt);
  });

  it("cae en el día correcto aunque el evento se pinte en otra zona", () => {
    const event = manualWorkEvent({
      date: { day: 31, month: 12, year: 2026 },
      categoryType: "simulator",
      timeZone: TZ,
    });

    // 31 de diciembre a las 09:00 en Madrid son las 08:00 UTC del día 31.
    expect(event.startsAt.startsWith("2026-12-31T08:00")).toBe(true);
    expect(event.day).toBe(31);
  });
});

describe("cuenta de días libres con días marcados a mano", () => {
  const diciembre = {
    1: [{ day: 1, month: 12, year: 2026, type: "rest", label: "VAC" }],
    2: [{ day: 2, month: 12, year: 2026, type: "rest", label: "VAC" }],
  };

  it("un día libre deja de serlo al marcarlo como trabajado", () => {
    const antes = countFreeDays({ ...diciembre }, PERIOD, dayOf, new Set());
    expect(antes).toBe(31);

    const curso = manualWorkEvent({
      date: { day: 2, month: 12, year: 2026 },
      categoryType: "training",
      timeZone: TZ,
    });
    const despues = countFreeDays(
      { ...diciembre, 2: [...diciembre[2], curso] },
      PERIOD,
      dayOf,
      new Set(),
    );

    expect(despues).toBe(30);
    expect(despues).toBe(antes - 1);
  });

  it("cuenta como trabajado para isWorkEvent sin reglas especiales", () => {
    WORK_CATEGORIES.forEach((category) => {
      const event = manualWorkEvent({
        date: { day: 9, month: 12, year: 2026 },
        categoryType: category.type,
        timeZone: TZ,
      });
      expect(isWorkEvent(event, new Set())).toBe(true);
    });
  });

  it("freeDaysOfMonth ofrece exactamente los días libres", () => {
    const eventos = [
      { day: 1, month: 12, year: 2026, type: "duty", label: "MAD-BCN" },
      { day: 15, month: 12, year: 2026, type: "rest", label: "VAC" },
    ];

    const libres = freeDaysOfMonth(eventos, PERIOD, dayOf, new Set());

    expect(libres).not.toContain(1);
    // Un día de descanso sigue siendo libre.
    expect(libres).toContain(15);
    expect(libres.length).toBe(30);
  });
});

describe("reconocer un evento marcado a mano", () => {
  it("distingue los días marcados a mano de los importados", () => {
    const manual = manualWorkEvent({
      date: { day: 7, month: 12, year: 2026 },
      categoryType: "office",
      timeZone: TZ,
    });
    expect(isManualWorkEvent(manual)).toBe(true);
    expect(isManualWorkEvent({ type: "office", source: "imported" })).toBe(false);
    expect(isManualWorkEvent({ type: "duty", source: "manual" })).toBe(false);
  });

  it("usa una etiqueta legible en el calendario", () => {
    expect(workEventLabel({ type: "simulator" })).toBe("Simulador");
    expect(workEventLabel({ type: "positioning-air" })).toBe("Posicionamiento por aire");
    expect(workEventLabel({ type: "duty", label: "MAD-BCN" })).toBe("MAD-BCN");
  });
});
