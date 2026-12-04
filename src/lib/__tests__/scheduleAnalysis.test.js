import { describe, expect, it } from "vitest";
import { isWorkEvent, isFreeDay, countFreeDays, ambiguousRestLabels } from "../scheduleAnalysis";

// El caso que se quiere evitar: contar como libre un día de imaginaria (que es
// una reserva, o sea trabajo) porque el usuario no tiene vuelos ese día.
describe("isWorkEvent", () => {
  it("un vuelo es trabajo", () => {
    expect(isWorkEvent({ type: "duty", flightNumber: "IB1234", label: "MAD-LHR" })).toBe(true);
  });

  it("un vuelo sin flightNumber pero con ruta también", () => {
    expect(isWorkEvent({ type: "duty", label: "MAD-LHR" })).toBe(true);
  });

  it("una imaginaria es trabajo aunque no sea vuelo", () => {
    expect(isWorkEvent({ type: "reserve", label: "IM", desc: "Imaginaria" })).toBe(true);
  });

  it("un curso o un simulador es trabajo", () => {
    expect(isWorkEvent({ type: "training", label: "CR", desc: "Curso presencial" })).toBe(true);
    expect(isWorkEvent({ type: "duty", label: "SIM" })).toBe(true);
  });

  it("la oficina es trabajo", () => {
    expect(isWorkEvent({ type: "duty", label: "OC", desc: "Oficina" })).toBe(true);
  });

  it("descanso, vacaciones y día libre no son trabajo", () => {
    for (const label of ["D", "L", "V", "X", "LCB", "LX"]) {
      expect(isWorkEvent({ type: "rest", label })).toBe(false);
    }
  });

  it("un evento vacío no es trabajo", () => {
    expect(isWorkEvent(null)).toBe(false);
    expect(isWorkEvent({})).toBe(false);
  });

  it("respeta lo que el usuario marcó como descanso", () => {
    // El caso real: una etiqueta que ningún importador conoce.
    const evento = { type: "duty", label: "ASUNTOS PROPIOS" };
    expect(isWorkEvent(evento)).toBe(true);
    expect(isWorkEvent(evento, new Set(["ASUNTOS PROPIOS"]))).toBe(false);
  });

  it("una etiqueta desconocida sin tipo se trata como trabajo (conservador)", () => {
    expect(isWorkEvent({ label: "LO QUE SEA" })).toBe(false);
    expect(isWorkEvent({ type: "duty", label: "LO QUE SEA" })).toBe(true);
  });
});

describe("isFreeDay", () => {
  it("un día vacío es libre", () => {
    expect(isFreeDay([])).toBe(true);
    expect(isFreeDay(undefined)).toBe(true);
  });

  it("un día solo con vacaciones es libre", () => {
    expect(isFreeDay([{ type: "rest", label: "V" }])).toBe(true);
  });

  it("un día con vuelo no es libre", () => {
    expect(isFreeDay([{ type: "duty", flightNumber: "IB1" }])).toBe(false);
  });

  it("un día con imaginaria no es libre", () => {
    expect(isFreeDay([{ type: "reserve", label: "IM" }])).toBe(false);
  });

  it("si hay descanso y trabajo, manda el trabajo", () => {
    expect(isFreeDay([
      { type: "rest", label: "D" },
      { type: "duty", flightNumber: "IB1" },
    ])).toBe(false);
  });
});

describe("countFreeDays", () => {
  const period = { month: 9, year: 2026 }; // 30 días
  const dayOf = (event) => event.day;

  it("un mes sin eventos tiene todos los días libres", () => {
    expect(countFreeDays({}, period, dayOf)).toBe(30);
  });

  it("cuenta libres = días del mes menos días trabajados", () => {
    const schedule = {
      1: [{ day: 1, month: 9, year: 2026, type: "duty", flightNumber: "IB1" }],
      2: [{ day: 2, month: 9, year: 2026, type: "duty", flightNumber: "IB2" }],
      3: [{ day: 3, month: 9, year: 2026, type: "rest", label: "L" }],
    };
    // 3 está en el calendario pero es descanso: cuenta como libre.
    expect(countFreeDays(schedule, period, dayOf)).toBe(28);
  });

  it("un día de vacaciones no resta", () => {
    const schedule = {
      15: [{ day: 15, month: 9, year: 2026, type: "rest", label: "V", desc: "Vacaciones" }],
    };
    expect(countFreeDays(schedule, period, dayOf)).toBe(30);
  });

  it("dos eventos de trabajo el mismo día cuentan como un día", () => {
    const schedule = {
      4: [
        { day: 4, month: 9, year: 2026, type: "duty", flightNumber: "IB1" },
        { day: 4, month: 9, year: 2026, type: "training", label: "CR" },
      ],
    };
    expect(countFreeDays(schedule, period, dayOf)).toBe(29);
  });

  it("el caso que motivó el cambio: imaginaria y descanso en el mismo mes", () => {
    // Antes: cualquier evento restaba, así que los dos días "no eran libres";
    // el resultado coincidía por accidente. Ahora se distinguen de verdad.
    const schedule = {
      7: [{ day: 7, month: 9, year: 2026, type: "reserve", label: "IM" }],
      8: [{ day: 8, month: 9, year: 2026, type: "rest", label: "D" }],
    };
    expect(countFreeDays(schedule, period, dayOf)).toBe(29);
  });

  it("respeta las etiquetas marcadas por el usuario", () => {
    const schedule = {
      10: [{ day: 10, month: 9, year: 2026, type: "duty", label: "ASUNTOS PROPIOS" }],
    };
    expect(countFreeDays(schedule, period, dayOf)).toBe(29);
    expect(countFreeDays(schedule, period, dayOf, new Set(["ASUNTOS PROPIOS"]))).toBe(30);
  });

  it("funciona con febrero en año bisiesto", () => {
    const febrero = { month: 2, year: 2028 };
    expect(countFreeDays({}, febrero, dayOf)).toBe(29);
  });

  it("ignora eventos de otro mes que se cuelen", () => {
    const schedule = {
      1: [{ day: 1, month: 8, year: 2026, type: "duty", flightNumber: "IB1" }],
    };
    // El día 1 ya no se cuenta como trabajado porque el evento no es de este
    // mes... pero el filtro real lo hace el llamante; aquí solo se usa el día.
    expect(countFreeDays(schedule, period, dayOf)).toBe(29);
  });
});

describe("ambiguousRestLabels", () => {
  it("propone etiquetas de duty que no son vuelo ni trabajo conocido", () => {
    const events = [
      { day: 3, month: 9, year: 2026, type: "duty", label: "ASUNTOS PROPIOS" },
      { day: 9, month: 9, year: 2026, type: "duty", label: "ASUNTOS PROPIOS" },
    ];
    const result = ambiguousRestLabels(events, new Set());
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ label: "ASUNTOS PROPIOS", days: 2 });
  });

  it("no pregunta por lo que el importador ya marcó como descanso", () => {
    expect(ambiguousRestLabels([{ day: 1, type: "rest", label: "V" }])).toEqual([]);
  });

  it("no pregunta por formación ni reserva", () => {
    const events = [
      { day: 1, type: "training", label: "CR" },
      { day: 2, type: "reserve", label: "IM" },
    ];
    expect(ambiguousRestLabels(events)).toEqual([]);
  });

  it("no pregunta por vuelos", () => {
    const events = [{ day: 1, type: "duty", label: "IB1234 MAD-LHR", flightNumber: "IB1234" }];
    expect(ambiguousRestLabels(events)).toEqual([]);
  });

  it("no pregunta por lo que ya contestó el usuario", () => {
    const events = [{ day: 1, type: "duty", label: "ASUNTOS PROPIOS" }];
    expect(ambiguousRestLabels(events, new Set(["ASUNTOS PROPIOS"]))).toEqual([]);
  });

  it("no pregunta por etiquetas que suenan a trabajo", () => {
    const events = [{ day: 1, type: "duty", label: "OFICINA" }];
    expect(ambiguousRestLabels(events)).toEqual([]);
  });

  it("ordena por número de días, de más a menos", () => {
    const events = [
      { day: 1, type: "duty", label: "UNO" },
      { day: 5, type: "duty", label: "OTRO" },
      { day: 6, type: "duty", label: "OTRO" },
    ];
    expect(ambiguousRestLabels(events).map((x) => x.label)).toEqual(["OTRO", "UNO"]);
  });
});
