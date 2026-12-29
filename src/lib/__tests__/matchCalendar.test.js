import { describe, expect, it } from "vitest";

import {
  DAY_MINUTES,
  buildDayTimeline,
  buildMonthSegments,
  getCalendarGridMonths,
  minutosDelDia,
  summarizeDay,
} from "../matchCalendar";
import { groupFriendMatches } from "../friendMatches";

/* El calendario de coincidencias: los mismos datos que la lista, colocados en
 * la rejilla del mes. Lo que se prueba aquí es la colocación, no el cálculo de
 * coincidencias, que vive en friendMatches.js. */

const grupo = (overrides) => ({
  key: "k",
  date: "2026-12-02",
  locationType: "freetime",
  matches: [],
  ...overrides,
});

/* Como lo genera friendMatches: el rato repartido por día. */
const raton = (startAt, endAt, localDate) => {
  // Si no se indica el día, se toma el del propio inicio (en Madrid).
  const dia =
    localDate ||
    new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(
      new Date(startAt),
    );
  return {
    localDate: dia,
    startedAt: startAt,
    endedAt: endAt,
    freeDays: [{ localDate: dia, startAt, endAt }],
  };
};

/* Un tramo como lo genera el motor: con el reparto por día y sus personas. */
const conParticipantes = (localDate, startAt, endAt, participants) => ({
  ...raton(startAt, endAt, localDate),
  participants,
});

describe("meses visibles en la cuadrícula mensual", () => {
  it("incluye solo los meses adyacentes que aportan celdas", () => {
    expect(getCalendarGridMonths(12, 2026)).toEqual([
      { month: 11, year: 2026 },
      { month: 12, year: 2026 },
      { month: 1, year: 2027 },
    ]);
    expect(getCalendarGridMonths(2, 2021)).toEqual([{ month: 2, year: 2021 }]);
  });
});

describe("colocar coincidencias en el día", () => {
  it("no atribuye a todos los participantes la coincidencia de una pareja", () => {
    const matches = [
      {
        type: "same_flight",
        locationType: "flight",
        flightNumber: "IB100",
        route: "MAD-BCN",
        localDate: "2026-12-02",
        startedAt: "2026-12-02T08:00:00Z",
        endedAt: "2026-12-02T09:00:00Z",
        participants: [
          { id: "pedro", username: "Pedro" },
          { id: "alfonso", username: "Alfonso" },
        ],
      },
      {
        type: "same_flight",
        locationType: "flight",
        flightNumber: "IB100",
        route: "MAD-BCN",
        localDate: "2026-12-02",
        startedAt: "2026-12-02T11:00:00Z",
        endedAt: "2026-12-02T12:00:00Z",
        participants: [
          { id: "me", username: "Tú" },
          { id: "pedro", username: "Pedro" },
        ],
      },
    ];
    const groups = groupFriendMatches(matches);
    const segments = buildMonthSegments(groups, {
      peopleCount: 3,
      timeZone: "Europe/Madrid",
    }).get("2026-12-02");

    expect(groups).toHaveLength(1);
    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({
      people: [
        { id: "pedro", username: "Pedro" },
        { id: "alfonso", username: "Alfonso" },
      ],
      intensity: 2 / 3,
      all: false,
    });
    expect(segments[1]).toMatchObject({
      people: [
        { id: "me", username: "Tú" },
        { id: "pedro", username: "Pedro" },
      ],
      intensity: 2 / 3,
      all: false,
    });
  });

  it("un rato de la mañana ocupa su franja, no el día entero", () => {
    const segmentos = buildMonthSegments(
      [
        grupo({
          matches: [
            raton("2026-12-02T08:00:00.000Z", "2026-12-02T10:00:00.000Z"),
          ],
        }),
      ],
      { peopleCount: 2, timeZone: "Europe/Madrid" },
    );
    const [tramo] = segmentos.get("2026-12-02");
    // 09:00 a 11:00 en Madrid.
    expect(tramo.start).toBe(9 * 60);
    expect(tramo.end).toBe(11 * 60);
    expect(tramo.minutes).toBe(120);
  });

  it.each([
    ["flight", "2026-12-02T08:00:00Z", "2026-12-02T10:00:00Z"],
    ["simulator", "2026-12-02T08:00:00Z", "2026-12-02T10:00:00Z"],
  ])("coloca coincidencias %s sin `freeDays` en el calendario", (locationType, startedAt, endedAt) => {
    const segmentos = buildMonthSegments(
      [
        grupo({
          locationType,
          matches: [
            {
              startedAt,
              endedAt,
              participants: [
                { id: "me", username: "Tú" },
                { id: "ana", username: "ana" },
              ],
            },
          ],
        }),
      ],
      { peopleCount: 2, timeZone: "Europe/Madrid" },
    );
    const [tramo] = segmentos.get("2026-12-02");
    expect(tramo.kind).toBe(locationType);
    expect(tramo.start).toBe(9 * 60);
    expect(tramo.end).toBe(11 * 60);
    expect(tramo.people).toHaveLength(2);
  });

  it("un rato que cruza la medianoche aparece en los dos días", () => {
    // El caso del 1 al 2 de diciembre: 23:45 → 14:05.
    const segmentos = buildMonthSegments(
      [
        grupo({
          date: "2026-12-01",
          matches: [
            {
              localDate: "2026-12-01",
              startedAt: "2026-12-01T22:45:00.000Z",
              endedAt: "2026-12-02T13:05:00.000Z",
              freeDays: [
                {
                  localDate: "2026-12-01",
                  startAt: "2026-12-01T22:45:00.000Z",
                  endAt: "2026-12-01T23:00:00.000Z",
                },
                {
                  localDate: "2026-12-02",
                  startAt: "2026-12-01T23:00:00.000Z",
                  endAt: "2026-12-02T13:05:00.000Z",
                },
              ],
            },
          ],
        }),
      ],
      { peopleCount: 2, timeZone: "Europe/Madrid" },
    );
    const dia1 = segmentos.get("2026-12-01");
    const dia2 = segmentos.get("2026-12-02");
    expect(dia1).toHaveLength(1);
    expect(dia2).toHaveLength(1);
    expect(dia1[0].start).toBe(23 * 60 + 45); // 23:45
    expect(dia1[0].end).toBe(DAY_MINUTES); // hasta el borde del día
    expect(dia2[0].start).toBe(0);
    expect(dia2[0].end).toBe(14 * 60 + 5); // 14:05, la firma
  });

  it("en la celda mensual un día libre parcial no se confunde con uno de todo el grupo", () => {
    const diaLibreDeDos = grupo({
      key: "amigos-libres",
      locationType: "dayoff",
      matches: [
        {
          participants: [
            { id: "bea", username: "Bea" },
            { id: "pablo", username: "Pablo" },
          ],
        },
      ],
    });
    const ratoDeTodos = grupo({
      key: "rato-todos",
      locationType: "freetime",
      matches: [
        conParticipantes(
          "2026-12-02",
          "2026-12-02T09:00:00.000Z",
          "2026-12-02T11:00:00.000Z",
          [
            { id: "me", username: "Tú" },
            { id: "bea", username: "Bea" },
            { id: "pablo", username: "Pablo" },
          ],
        ),
      ],
    });

    const segmentos = buildMonthSegments([diaLibreDeDos, ratoDeTodos], {
      peopleCount: 3,
      timeZone: "Europe/Madrid",
    }).get("2026-12-02");

    expect(segmentos.map((segmento) => segmento.kind)).toEqual(["freetime"]);
    expect(segmentos[0].all).toBe(true);
  });

  it("un día libre ocupa el día entero y manda sobre lo demás", () => {
    const segmentos = buildMonthSegments(
      [
        grupo({
          key: "a",
          locationType: "dayoff",
          matches: [
            {
              participants: [
                { id: "me", username: "Tú" },
                { id: "f1", username: "ana" },
              ],
            },
          ],
        }),
        grupo({
          key: "b",
          matches: [
            {
              ...raton("2026-12-02T08:00:00.000Z", "2026-12-02T10:00:00.000Z"),
              participants: [
                { id: "me", username: "Tú" },
                { id: "f1", username: "ana" },
              ],
            },
          ],
        }),
      ],
      { peopleCount: 2, timeZone: "Europe/Madrid" },
    );
    const tramos = segmentos.get("2026-12-02");
    expect(tramos).toHaveLength(1);
    expect(tramos[0].kind).toBe("dayoff");
    expect(tramos[0].start).toBe(0);
    expect(tramos[0].end).toBe(DAY_MINUTES);
  });
});

describe("la intensidad dice cuánta gente coincide", () => {
  const conGente = (ids, extra = {}) =>
    grupo({
      matches: [
        conParticipantes(
          "2026-12-02",
          "2026-12-02T08:00:00.000Z",
          "2026-12-02T10:00:00.000Z",
          ids.map((id) => ({ id, username: id })),
        ),
      ],
      ...extra,
    });

  it("dos de cuatro es la mitad de intenso y no es «todos»", () => {
    const segmentos = buildMonthSegments([conGente(["me", "ana"])], {
      peopleCount: 4,
      timeZone: "Europe/Madrid",
    });
    const [tramo] = segmentos.get("2026-12-02");
    expect(tramo.intensity).toBeCloseTo(0.5);
    expect(tramo.all).toBe(false);
    expect(tramo.people.map((p) => p.id)).toEqual(["me", "ana"]);
  });

  it("con todos coincide al máximo", () => {
    const segmentos = buildMonthSegments([conGente(["me", "ana", "luis"])], {
      peopleCount: 3,
      timeZone: "Europe/Madrid",
    });
    const [tramo] = segmentos.get("2026-12-02");
    expect(tramo.intensity).toBe(1);
    expect(tramo.all).toBe(true);
  });

  it("una coincidencia de una persona nunca supera el máximo", () => {
    // Puede pasar con una coincidencia de escala que no incluye a todos.
    const segmentos = buildMonthSegments([conGente(["me"])], {
      peopleCount: 2,
      timeZone: "Europe/Madrid",
    });
    const [tramo] = segmentos.get("2026-12-02");
    expect(tramo.intensity).toBeLessThanOrEqual(1);
    expect(tramo.intensity).toBeCloseTo(0.5);
  });
});

describe("la casilla no se satura", () => {
  it("dos coincidencias solapadas se quedan en una, la más intensa", () => {
    const segmentos = buildMonthSegments(
      [
        grupo({
          key: "poca",
          locationType: "city",
          matches: [
            conParticipantes("2026-12-02", "2026-12-02T08:00:00.000Z", "2026-12-02T14:00:00.000Z", [{ id: "me", username: "Tú" }]),
          ],
        }),
        grupo({
          key: "mucha",
          matches: [
            conParticipantes("2026-12-02", "2026-12-02T09:00:00.000Z", "2026-12-02T12:00:00.000Z", [
                { id: "me", username: "Tú" },
                { id: "ana", username: "ana" },
              ]),
          ],
        }),
      ],
      { peopleCount: 2, timeZone: "Europe/Madrid" },
    );
    const tramos = segmentos.get("2026-12-02");
    expect(tramos).toHaveLength(1);
    expect(tramos[0].key).toBe("mucha");
  });

  it("dos coincidencias en horas distintas sí se pintan las dos", () => {
    const segmentos = buildMonthSegments(
      [
        grupo({
          key: "manana",
          matches: [
            conParticipantes("2026-12-02", "2026-12-02T07:00:00.000Z", "2026-12-02T08:00:00.000Z", [{ id: "me", username: "Tú" }]),
          ],
        }),
        grupo({
          key: "tarde",
          matches: [
            conParticipantes("2026-12-02", "2026-12-02T16:00:00.000Z", "2026-12-02T19:00:00.000Z", [{ id: "me", username: "Tú" }]),
          ],
        }),
      ],
      { peopleCount: 2, timeZone: "Europe/Madrid" },
    );
    expect(segmentos.get("2026-12-02")).toHaveLength(2);
  });
});

describe("resumen del día", () => {
  it("junta a todas las personas de todos los tramos", () => {
    const segmentos = buildMonthSegments(
      [
        grupo({
          key: "a",
          matches: [
            conParticipantes("2026-12-02", "2026-12-02T07:00:00.000Z", "2026-12-02T08:00:00.000Z", [{ id: "ana", username: "ana" }]),
          ],
        }),
        grupo({
          key: "b",
          matches: [
            conParticipantes("2026-12-02", "2026-12-02T16:00:00.000Z", "2026-12-02T19:00:00.000Z", [
                { id: "ana", username: "ana" },
                { id: "luis", username: "luis" },
              ]),
          ],
        }),
      ],
      { peopleCount: 3, timeZone: "Europe/Madrid" },
    );
    const resumen = summarizeDay(segmentos.get("2026-12-02"));
    expect(resumen.count).toBe(2);
    expect(resumen.minutes).toBe(4 * 60);
    expect(resumen.people.map((p) => p.id).sort()).toEqual(["ana", "luis"]);
    expect(resumen.strongest.key).toBe("b");
  });

  it("un día sin coincidencias no inventa resumen", () => {
    expect(summarizeDay([])).toEqual({
      count: 0,
      minutes: 0,
      people: [],
      strongest: null,
    });
  });
});

describe("la línea temporal del día", () => {
  const usuarios = [
    {
      id: "me",
      username: "Tú",
      events: [
        {
          id: "v1",
          label: "MAD-LIS",
          startsAt: "2026-12-02T13:50:00.000Z",
          endsAt: "2026-12-02T15:15:00.000Z",
        },
      ],
    },
    { id: "ana", username: "ana", events: [] },
  ];

  it("pone cada actividad en su franja horaria", () => {
    const { filas } = buildDayTimeline(usuarios, [], {
      year: 2026,
      month: 12,
      day: 2,
      timeZone: "Europe/Madrid",
    });
    const mia = filas.find((fila) => fila.id === "me");
    expect(mia.blocks).toHaveLength(1);
    expect(mia.blocks[0].start).toBe(14 * 60 + 50); // 14:50 Madrid
    expect(mia.blocks[0].end).toBe(16 * 60 + 15); // 16:15
  });

  it("una actividad que cruza la medianoche llega al borde del día de salida", () => {
    const { filas } = buildDayTimeline(
      [
        {
          id: "me",
          username: "Tú",
          events: [
            {
              id: "largo",
              label: "IB1",
              startsAt: "2026-12-02T21:00:00.000Z", // 22:00 Madrid
              endsAt: "2026-12-03T01:00:00.000Z", // 02:00 del 3
            },
          ],
        },
      ],
      [],
      { year: 2026, month: 12, day: 2, timeZone: "Europe/Madrid" },
    );
    expect(filas[0].blocks[0].start).toBe(22 * 60);
    expect(filas[0].blocks[0].end).toBe(DAY_MINUTES);
  });

  it("en el día de llegada recorta la actividad a su hora real de fin", () => {
    const { filas } = buildDayTimeline(
      [
        {
          id: "swiftair",
          username: "Swiftair",
          events: [
            {
              id: "tls-cdg",
              label: "TLS-CDG",
              startsAt: "2026-12-30T22:30:00.000Z", // 23:30 del día 30
              endsAt: "2026-12-31T01:15:00.000Z", // 02:15 del día 31
            },
          ],
        },
      ],
      [],
      { year: 2026, month: 12, day: 31, timeZone: "Europe/Madrid" },
    );
    expect(filas[0].blocks).toHaveLength(1);
    expect(filas[0].blocks[0].start).toBe(0);
    expect(filas[0].blocks[0].end).toBe(2 * 60 + 15);
  });

  it("las franjas comunes del día salen junto a las filas", () => {
    const { segments } = buildDayTimeline(
      usuarios,
      [
        grupo({
          matches: [
            conParticipantes("2026-12-02", "2026-12-02T08:00:00.000Z", "2026-12-02T10:00:00.000Z", [
                { id: "me", username: "Tú" },
                { id: "ana", username: "ana" },
              ]),
          ],
        }),
      ],
      { year: 2026, month: 12, day: 2, timeZone: "Europe/Madrid" },
    );
    expect(segments).toHaveLength(1);
    expect(segments[0].people).toHaveLength(2);
  });
});

describe("minutosDelDia", () => {
  it("lee el reloj de la zona, no el de UTC", () => {
    // 14:05 en Madrid son 13:05 UTC: el eje debe decir 845, no 785.
    expect(minutosDelDia("2026-12-02T13:05:00.000Z", "Europe/Madrid")).toBe(
      14 * 60 + 5,
    );
  });

  it("la medianoche es el minuto cero", () => {
    expect(minutosDelDia("2026-12-01T23:00:00.000Z", "Europe/Madrid")).toBe(0);
  });
});
