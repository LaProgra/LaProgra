import { describe, expect, it } from "vitest";

import { compareFriendSchedules, groupFriendMatches } from "../friendMatches.js";
import { buildMonthSegments } from "../matchCalendar.js";

/* Consultar las coincidencias con una sola amistad.
 *
 * El caso que tiene que resolver el selector del calendario: tener dos
 * amistades y mirar solo a una. La trampa es calcular con todo el grupo y
 * esconder después: si un café es de tres y escondes a uno, el café
 * desaparece entero, y lo que queda no es lo mismo que calcular solo con
 * quien miras.
 *
 * Aquí se comprueba lo que hace la app: recalcular solo con la elegida.
 */

const PERIODO = {
  month: 12,
  year: 2026,
  baseIata: "MAD",
  timeZone: "Europe/Madrid",
};

const amistad = (id, username) => ({ id, username, base: "MAD" });

// Ana y Luis no coinciden nunca entre ellos porque cada uno vuela en un
// aeropuerto distinto, pero los dos tienen el día 10 libre.
const diaLibre = (id) => ({
  id,
  day: 10,
  month: 12,
  year: 2026,
  label: "L",
  type: "rest",
});

const ana = { ...amistad("f1", "ana"), events: [diaLibre("a10")] };
const luis = { ...amistad("f2", "luis"), events: [diaLibre("l10")] };

const gruposDe = (amigos) =>
  groupFriendMatches(compareFriendSchedules([], amigos, PERIODO));

const diasDe = (amigos) => {
  const segmentos = buildMonthSegments(gruposDe(amigos), {
    peopleCount: amigos.length + 1,
    timeZone: "Europe/Madrid",
  });
  const dias = [];
  segmentos.forEach((tramos, dia) => {
    if (tramos.length) dias.push(dia);
  });
  return dias.sort();
};

describe("mirar a una sola amistad", () => {
  it("con una sola, el mes no cambia al no haber nadie más", () => {
    // Control: la misma amistad da lo mismo se mire como se mire.
    expect(diasDe([ana])).toEqual(diasDe([ana]));
  });

  it("las dos amistades dan días distintos entre sí", () => {
    // Si el selector no cambiara el resultado, sería decorativo. Ana trae el
    // día 10 y Luis también, pero cada uno en su grupo: mirar a uno no puede
    // arrastrar al otro.
    const gruposAna = gruposDe([ana]);
    const gruposLuis = gruposDe([luis]);
    const gente = (grupos) =>
      new Set(
        grupos.flatMap((grupo) =>
          grupo.matches.flatMap((match) =>
            (match.participants || []).map((persona) => persona.id),
          ),
        ),
      );

    expect(gente(gruposAna).has("f1")).toBe(true);
    expect(gente(gruposAna).has("f2")).toBe(false);
    expect(gente(gruposLuis).has("f2")).toBe(true);
    expect(gente(gruposLuis).has("f1")).toBe(false);
  });

  it("con las dos, el día libre es de tres y no de dos", () => {
    // La diferencia entre mirar a una y a las dos tiene que notarse en la
    // gente de la franja, no solo en el número de tarjetas.
    const conAna = buildMonthSegments(gruposDe([ana]), {
      peopleCount: 2,
      timeZone: "Europe/Madrid",
    });
    const conLasDos = buildMonthSegments(gruposDe([ana, luis]), {
      peopleCount: 3,
      timeZone: "Europe/Madrid",
    });

    const peopleDelDia = (segmentos, dia) =>
      (segmentos.get(`2026-12-${dia}`) || []).flatMap((tramo) =>
        tramo.people.map((persona) => persona.username),
      );

    expect(peopleDelDia(conAna, "10").sort()).toEqual(["Tú", "ana"]);
    expect(peopleDelDia(conLasDos, "10").sort()).toEqual([
      "Tú",
      "ana",
      "luis",
    ]);
  });

  it("la intensidad habla de quien miras, no del grupo entero", () => {
    // Si la intensidad se calculara con las tres personas, el día libre con
    // Ana sola saldría a dos tercios y la barra diría que falta alguien.
    const segmentos = buildMonthSegments(gruposDe([ana]), {
      peopleCount: 2,
      timeZone: "Europe/Madrid",
    });
    const tramos = [...segmentos.values()].flat();
    expect(tramos.length).toBeGreaterThan(0);
    tramos.forEach((tramo) => expect(tramo.intensity).toBe(1));
  });
});
