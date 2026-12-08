import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";

import { compareFriendSchedules, groupFriendMatches } from "../friendMatches";
import { importIberiaSchedule } from "../../importers/iberiaScheduleImporter";
import { importSwiftairSchedule } from "../../importers/swiftairScheduleImporter";

// Noviembre de 2026, con las dos programaciones reales.
//
// Hasta ahora solo había fixture de diciembre, y las pruebas de noviembre se
// hacían contra un mes vacío: el sistema lo interpretaba como «libre todo el
// mes» y salían tarjetas sin sentido. Con noviembre de verdad se ve si el
// cálculo aguanta un mes de trabajo normal.
//
// Iberia vuela 16 días (varios con tres y cuatro tramos) y libra 14. Swiftair
// vuela casi todos los días y libra el 25 y el 27, además de los descansos
// marcados del 21 y el 22.

const fixtures = path.join(__dirname, "fixtures");

const flat = (result) => Object.values(result.events || {}).flat();

const iberiaNov = flat(
  importIberiaSchedule(
    fs.readFileSync(path.join(fixtures, "iberia_nov2026.csv"), "latin1"),
  ),
);

const swiftairNov = flat(
  importSwiftairSchedule(
    fs.readFileSync(path.join(fixtures, "swiftair_nov_dic.csv"), "utf8"),
  ),
).filter((event) => event.month === 11 && event.year === 2026);

const compararNov = (extra = {}) =>
  compareFriendSchedules(
    iberiaNov,
    [{ id: "f1", username: "swiftair", base: "MAD", events: swiftairNov }],
    { month: 11, year: 2026, baseIata: "MAD", timeZone: "Europe/Madrid", ...extra },
  );

describe("coincidencias de noviembre con las dos programaciones reales", () => {
  it("las dos muestras de noviembre se importan", () => {
    expect(iberiaNov.length).toBeGreaterThan(35);
    expect(swiftairNov.length).toBeGreaterThan(30);
  });

  it("los días libres en común son los que salen de cruzar las dos agendas", () => {
    // Iberia no vuela: 4,8,9,10,15,16,20,21,22,23,24,25,26,27
    // Swiftair no vuela: 21,22 (descanso marcado) y 25,27 (sin nada)
    // La intersección es 21, 22, 25 y 27.
    const matches = compararNov();
    const libres = matches
      .filter((match) => match.locationType === "dayoff")
      .map((match) => match.day)
      .sort((a, b) => a - b);
    expect(libres).toEqual([21, 22, 25, 27]);
  });

  it("un día sin evento no es lo mismo que un día de descanso marcado", () => {
    // Etiquetas de descanso que trae cada agenda:
    //   Iberia:    22 (XA), 23, 24, 25, 26 (X)
    //   Swiftair:  21 (L), 22 (L)
    // Los días libres en común son 21, 22, 25 y 27. Solo 22 y 25 tienen
    // descanso declarado en **las dos**: el 21 solo lo declara Swiftair y el 27
    // no lo declara nadie (los dos simplemente no tienen nada).
    const matches = compararNov();
    const etiquetasPorDia = new Map(
      matches
        .filter((match) => match.locationType === "dayoff")
        .map((match) => [match.day, (match.labels || []).filter(Boolean)]),
    );
    expect(etiquetasPorDia.get(21)).toEqual(["L"]);
    expect(etiquetasPorDia.get(22).sort()).toEqual(["L", "XA"]);
    expect(etiquetasPorDia.get(25)).toEqual(["X"]);
    expect(etiquetasPorDia.get(27)).toEqual([]);
  });

  it("no inventa coincidencias de escala en Madrid", () => {
    // Iberia aterriza en MAD el 30 de octubre y vuelve a volar el 1 de
    // noviembre: entre medias está en casa, no en la terminal.
    const grupos = groupFriendMatches(compararNov());
    const enMadrid = grupos.filter(
      (group) => group.locationType === "airport" && group.airportIata === "MAD",
    );
    expect(enMadrid).toHaveLength(0);
  });

  it("todo lo que sale tiene sentido: ni huecos negativos ni ventanas al revés", () => {
    compararNov().forEach((match) => {
      expect(match.distanceMinutes).toBeGreaterThanOrEqual(0);
      expect(new Date(match.endedAt) >= new Date(match.startedAt)).toBe(true);
      // Y nunca se sale del mes que se está mirando.
      expect(match.startedAt.startsWith("2026-10") || match.startedAt.startsWith("2026-11")).toBe(true);
    });
  });
});
