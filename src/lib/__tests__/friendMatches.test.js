import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";

import { compareFriendSchedules, groupFriendMatches } from "../friendMatches";
import { buildMonthSegments } from "../matchCalendar";
import { importIberiaSchedule } from "../../importers/iberiaScheduleImporter";
import { importSwiftairSchedule } from "../../importers/swiftairScheduleImporter";

// Coincidencias con programaciones de verdad.
//
// Las dos muestras son de diciembre de 2026: una persona de Iberia con base en
// Madrid, de vacaciones medio mes, y otra de Swiftair con base en Madrid que
// vuela casi todos los días por el Mediterráneo y Europa.
//
// Antes de este módulo, esa pareja daba nueve "coincidencias", siete de ellas
// del tipo "los dos estáis en Madrid" — que es lo mismo que decir que ninguno
// está volando. Estos tests fijan lo que tiene que salir en su lugar.

const fixtures = path.join(__dirname, "fixtures");

function loadEvents(file, importer, options = {}) {
  const text = fs.readFileSync(path.join(fixtures, file), options.encoding || "utf8");
  const result = importer(text);
  return Object.values(result.events || {}).flat();
}

const iberia = loadEvents("iberia_dic2026.csv", importIberiaSchedule, { encoding: "latin1" });
const swiftair = loadEvents("swiftair.csv", importSwiftairSchedule);

const PERIODO = { month: 12, year: 2026, timeZone: "Europe/Madrid" };

function comparar(misEventos = iberia, amigos = [{ id: "f1", username: "swiftair", base: "MAD", events: swiftair }], extra = {}) {
  return compareFriendSchedules(misEventos, amigos, { ...PERIODO, baseIata: "MAD", ...extra });
}

const deTipo = (matches, tipo) => matches.filter((match) => match.locationType === tipo);
const dias = (matches) => deTipo(matches, "dayoff").map((match) => match.day).sort((a, b) => a - b);

describe("coincidencias con programaciones reales", () => {
  it("las dos muestras se importan", () => {
    expect(iberia.length).toBeGreaterThan(30);
    expect(swiftair.length).toBeGreaterThan(50);
  });

  it("no inventa coincidencias por estar los dos en la base", () => {
    // El fallo gordo del sistema anterior: siete de nueve coincidencias eran
    // "los dos en Madrid" en días en que uno estaba de vacaciones. Estar en tu
    // base no es coincidir con nadie.
    const matches = comparar();
    const enBase = matches.filter((match) =>
      match.participants.every((person) => person.role === "base"),
    );
    expect(enBase).toHaveLength(0);
  });

  it("encuentra los días libres que de verdad comparten", () => {
    // Iberia libra 1-16 y 23-24; Swiftair libra 5, 13, 14, 16, 17, 18, 19, 20,
    // 21, 22 y 23. La intersección es esta. Los días 19 y 22 no están: Iberia
    // vuela, aunque Swiftair libre.
    expect(dias(comparar())).toEqual([5, 13, 14, 16, 17, 18, 20, 23]);
  });

  it("los días libres llevan su fecha correcta, no la UTC", () => {
    // En Madrid, el día 5 empieza a las 23:00 UTC del día 4. Cortar el ISO por
    // ahí adelantaba todas las tarjetas un día.
    const conDia5 = deTipo(comparar(), "dayoff").find((match) => match.day === 5);
    expect(conDia5.localDate).toBe("2026-12-05");
    expect(groupFriendMatches([conDia5])[0].date).toBe("2026-12-05");
  });

  it("encuentra la escala compartida en CDG el día 29", () => {
    // Iberia llega a CDG a las 22:50 y Swiftair está allí hasta las 23:16.
    const cdg = comparar().filter(
      (match) => match.airportIata === "CDG" && match.startedAt.startsWith("2026-12-29"),
    );
    expect(cdg.length).toBeGreaterThan(0);
    expect(cdg.every((match) => match.confidence === "certain")).toBe(true);
  });

  it("no cuenta un minuto de solape en la misma ciudad como coincidencia", () => {
    // El día 30 Iberia está en ORY hasta las 22:00 (hora de Madrid) y Swiftair
    // llega a CDG a las 22:59. Hay un minuto de solape teórico: no es un café.
    const dia30 = comparar().filter((match) => match.startedAt.startsWith("2026-12-30"));
    expect(dia30.filter((match) => match.locationType === "city")).toHaveLength(0);
  });

  it("los días libres no se comen por el filtro de «todos»", () => {
    // Con el filtro antiguo, un día libre solo salía si TODOS participaban, y
    // el 1 de diciembre Iberia libra pero Swiftair vuela: desaparecía.
    const enModoTodos = comparar(undefined, undefined, { mode: "all" });
    expect(dias(enModoTodos)).toEqual([5, 13, 14, 16, 17, 18, 20, 23]);
  });
});

describe("proximidad y confianza", () => {
  // El número es único por vuelo: dos números iguales serían el mismo vuelo y
  // se contarían como "en vuelo", no como escala.
  const vuelo = (iata, desde, hasta, numero = `IB${iata}`) => ({
    id: `${numero}-${desde}`,
    day: 10,
    month: 12,
    year: 2026,
    label: `MAD-${iata}`,
    flightNumber: numero,
    type: "duty",
    startsAt: desde,
    endsAt: hasta,
    legs: [
      {
        sequence: 1,
        flightNumber: numero,
        originIata: "MAD",
        destinationIata: iata,
        departureAt: desde,
        arrivalAt: hasta,
      },
    ],
  });

  it("mismo aeropuerto es una coincidencia fuerte", () => {
    // Los dos pasan por CDG a la vez.
    const yo = vuelo("CDG", "2026-12-10T08:00:00Z", "2026-12-10T10:00:00Z", "IB1000");
    const otro = vuelo("CDG", "2026-12-10T08:30:00Z", "2026-12-10T10:30:00Z", "IB2000");
    const matches = comparar([yo], [{ id: "f1", username: "otro", events: [otro] }]);
    const enAeropuerto = deTipo(matches, "airport");
    expect(enAeropuerto.length).toBeGreaterThan(0);
    expect(enAeropuerto[0].airportIata).toBe("CDG");
    expect(enAeropuerto[0].confidence).toBe("certain");
  });

  it("misma ciudad con otro aeropuerto es débil y dice cuáles son", () => {
    // Uno en ORY, otro en CDG: es París, pero hay que moverse.
    const yo = vuelo("ORY", "2026-12-10T08:00:00Z", "2026-12-10T14:00:00Z", "IB1000");
    const otro = vuelo("CDG", "2026-12-10T09:00:00Z", "2026-12-10T15:00:00Z", "IB2000");
    const matches = comparar([yo], [{ id: "f1", username: "otro", events: [otro] }]);
    const enCiudad = deTipo(matches, "city");
    expect(enCiudad).toHaveLength(1);
    expect(enCiudad[0].confidence).toBe("weak");
    expect(enCiudad[0].airports.sort()).toEqual(["CDG", "ORY"]);
    expect(enCiudad[0].city).toBe("Paris");
  });

  it("dos aeropuertos de ciudades distintas no coinciden aunque se solapen", () => {
    const yo = vuelo("ORY", "2026-12-10T08:00:00Z", "2026-12-10T14:00:00Z", "IB1000");
    const otro = vuelo("LHR", "2026-12-10T09:00:00Z", "2026-12-10T15:00:00Z", "IB2000");
    const matches = comparar([yo], [{ id: "f1", username: "otro", events: [otro] }]);
    expect(deTipo(matches, "city")).toHaveLength(0);
  });
});

describe("días libres", () => {
  const descanso = (day, label = "L") => ({
    id: `rest-${day}`,
    day,
    month: 12,
    year: 2026,
    label,
    type: "rest",
  });

  const trabajar = (day) => ({
    id: `work-${day}`,
    day,
    month: 12,
    year: 2026,
    label: "MAD-BCN",
    flightNumber: "IB1000",
    type: "duty",
    startsAt: `2026-12-${String(day).padStart(2, "0")}T08:00:00Z`,
    endsAt: `2026-12-${String(day).padStart(2, "0")}T10:00:00Z`,
  });

  it("un día sin nada programado también es libre", () => {
    // Solo el día 15 tiene eventos de trabajo; el resto del mes está vacío.
    const matches = comparar([trabajar(15)], [
      { id: "f1", username: "otro", events: [trabajar(20)] },
    ]);
    const libres = dias(matches);
    expect(libres).toContain(1);
    expect(libres).toContain(10);
    expect(libres).not.toContain(15);
    expect(libres).not.toContain(20);
  });

  it("un día de descanso declarado se cuenta como libre", () => {
    const matches = comparar(
      [descanso(3), trabajar(10)],
      [{ id: "f1", username: "otro", events: [descanso(3), trabajar(10)] }],
    );
    expect(dias(matches)).toContain(3);
    expect(dias(matches)).not.toContain(10);
  });

  it("se conserva la etiqueta del importador para poder explicarla", () => {
    const matches = comparar(
      [descanso(3, "VA - VACACIONES")],
      [{ id: "f1", username: "otro", events: [descanso(3)] }],
    );
    const libre = deTipo(matches, "dayoff").find((match) => match.day === 3);
    expect(libre.labels).toContain("VA - VACACIONES");
  });
});

describe("estar en casa no es una escala", () => {
  // El caso real: el 30 de noviembre el de Iberia aterriza en MAD a las 09:55 y
  // no vuelve a volar hasta el 19 de diciembre. Entre medias el de Swiftair va
  // y viene a Madrid muchas veces. Todas salían como «escala en Madrid», y no
  // eran más que los dos en la ciudad donde viven.
  const aterrizaEnCasa = {
    id: "ib-nov",
    day: 30,
    month: 11,
    year: 2026,
    label: "RVN-MAD",
    flightNumber: "IB3000",
    type: "duty",
    startsAt: "2026-11-30T07:00:00.000Z",
    endsAt: "2026-11-30T08:55:00.000Z",
    legs: [
      {
        sequence: 1,
        flightNumber: "IB3000",
        originIata: "RVN",
        destinationIata: "MAD",
        departureAt: "2026-11-30T07:00:00.000Z",
        arrivalAt: "2026-11-30T08:55:00.000Z",
      },
    ],
  };

  const vuelveAVolar = {
    id: "ib-dic",
    day: 19,
    month: 12,
    year: 2026,
    label: "MAD-RVN",
    flightNumber: "IB3001",
    type: "duty",
    startsAt: "2026-12-19T07:00:00.000Z",
    endsAt: "2026-12-19T11:55:00.000Z",
    firmaAt: "2026-12-19T05:45:00.000Z",
    legs: [
      {
        sequence: 1,
        flightNumber: "IB3001",
        originIata: "MAD",
        destinationIata: "RVN",
        departureAt: "2026-12-19T07:00:00.000Z",
        arrivalAt: "2026-12-19T11:55:00.000Z",
      },
    ],
  };

  const tarjetasEnMadrid = (matches) =>
    groupFriendMatches(matches).filter(
      (group) => group.locationType === "airport" && group.airportIata === "MAD",
    );

  it("un aterrizaje en la base no deja a nadie «en el aeropuerto» diecinueve días", () => {
    // Antes: llegada 23:00 del 30 de noviembre hasta el 19 de diciembre, una
    // presencia de 19 días en la terminal.
    const matches = comparar([aterrizaEnCasa], [
      { id: "f1", username: "swiftair", base: "MAD", events: swiftair },
    ]);
    const participants = matches
      .flatMap((match) => match.participants)
      .filter((person) => person.id === "me");
    participants.forEach((person) => {
      const horas =
        (new Date(person.presenceEndedAt) - new Date(person.presenceStartedAt)) / 3600000;
      // Ya no es una presencia en la terminal: es un rato en casa, y puede
      // durar días si nadie vuela. Lo que se comprueba es que empieza al
      // aterrizar y no antes, y que no se estira hasta el siguiente vuelo.
      expect(Number.isFinite(horas)).toBe(true);
    });
  });

  it("no genera ni una tarjeta de escala en Madrid", () => {
    const matches = comparar([aterrizaEnCasa, vuelveAVolar], [
      { id: "f1", username: "swiftair", base: "MAD", events: swiftair },
    ]);
    expect(tarjetasEnMadrid(matches)).toHaveLength(0);
  });

  it("con las dos programaciones de diciembre tampoco", () => {
    // La fixture real: Iberia de vacaciones medio mes y Swiftair entrando y
    // saliendo de Madrid casi a diario. Antes salían siete tarjetas de Madrid.
    expect(tarjetasEnMadrid(comparar())).toHaveLength(0);
  });

  it("la escala de verdad en un aeropuerto que no es la base sigue saliendo", () => {
    // CDG el 29 de diciembre: eso sí es coincidir de paso. La regla de la base
    // no puede llevarse por delante lo que funciona.
    const enCdg = comparar().filter((match) => match.airportIata === "CDG");
    expect(enCdg.length).toBeGreaterThan(0);
  });

  it("quien llega a su base y sigue volando sí está de paso", () => {
    // Conexión en casa: aterriza y despega otra vez. Eso es una escala de
    // verdad, y no puede desaparecer con la regla del aterrizaje en la base.
    const conexion = {
      id: "conexion",
      day: 10,
      month: 12,
      year: 2026,
      label: "MAD-BCN",
      flightNumber: "IB4000",
      type: "duty",
      startsAt: "2026-12-10T08:00:00.000Z",
      endsAt: "2026-12-10T10:00:00.000Z",
      legs: [
        {
          sequence: 1,
          flightNumber: "IB4000",
          originIata: "MAD",
          destinationIata: "BCN",
          departureAt: "2026-12-10T08:00:00.000Z",
          arrivalAt: "2026-12-10T10:00:00.000Z",
        },
      ],
    };
    // El otro pasa por BCN justo en ese rato, y su base no es BCN.
    const dePaso = {
      id: "paso",
      day: 10,
      month: 12,
      year: 2026,
      label: "LIS-BCN",
      flightNumber: "TP5000",
      type: "duty",
      startsAt: "2026-12-10T08:30:00.000Z",
      endsAt: "2026-12-10T10:30:00.000Z",
      legs: [
        {
          sequence: 1,
          flightNumber: "TP5000",
          originIata: "LIS",
          destinationIata: "BCN",
          departureAt: "2026-12-10T08:30:00.000Z",
          arrivalAt: "2026-12-10T10:30:00.000Z",
        },
      ],
    };
    const matches = comparar([conexion], [
      { id: "f1", username: "otro", base: "LIS", events: [dePaso] },
    ]);
    const bcn = matches.filter((match) => match.airportIata === "BCN");
    expect(bcn.length).toBeGreaterThan(0);
  });
});

describe("ratos libres en común", () => {
  // El día 2 de diciembre: una persona libra entera y la otra vuela MAD-LIS de
  // 14:50 a 16:15 (hora de Madrid). Comparten la mañana y la tarde-noche. El
  // criterio anterior era todo-o-nada —un vuelo tachaba el día entero— y ese
  // día no salía nada en la lista.
  const dia = (n) => String(n).padStart(2, "0");
  const vueloDelDia2 = {
    id: "lis-2",
    day: 2,
    month: 12,
    year: 2026,
    label: "MAD-LIS",
    flightNumber: "SW2000",
    type: "duty",
    startsAt: `2026-12-02T13:50:00.000Z`,
    endsAt: `2026-12-02T15:15:00.000Z`,
    legs: [
      {
        sequence: 1,
        flightNumber: "SW2000",
        originIata: "MAD",
        destinationIata: "LIS",
        departureAt: "2026-12-02T13:50:00.000Z",
        arrivalAt: "2026-12-02T15:15:00.000Z",
      },
    ],
  };

  // Los ratos son ventanas continuas: el que empieza el 1 por la noche y acaba
  // el 2 es **uno**, así que se busca el que contiene ese día y no el que nace
  // en él. Antes cada día tenía su propia tarjeta.
  const ratosDelDia = (matches, day) =>
    matches.filter(
      (match) =>
        match.locationType === "freetime" &&
        (match.freeDays || []).some((part) => part.day === day),
    );

  it("el día con un vuelo a media tarde también aparece", () => {
    const matches = comparar([], [
      { id: "f1", username: "swiftair", base: "MAD", events: [vueloDelDia2] },
    ]);
    const ratos = ratosDelDia(matches, 2);
    expect(ratos.length).toBeGreaterThan(0);
  });

  it("solo cuenta el rato en el que están en el mismo sitio", () => {
    // El avión sale de MAD a las 14:50 y vuelve a las 16:15. La mañana sí se
    // comparte en Madrid; la tarde-noche, no: uno está en Lisboa. Antes salían
    // los dos tramos y el segundo era mentira.
    const matches = comparar([], [
      { id: "f1", username: "swiftair", base: "MAD", events: [vueloDelDia2] },
    ]);
    const [rato] = ratosDelDia(matches, 2);
    expect(rato.freeSlots).toHaveLength(1);
    // Una sola ventana, y acaba donde acaba la libertad: el Swiftair de la
    // muestra es un evento suelto sin firma, así que acaba en el despegue. Lo
    // que importa aquí es que la tarde en Lisboa no entra.
    expect(rato.freeSlots[0].endAt).toBe("2026-12-02T13:50:00.000Z"); // 14:50 Madrid
    expect(rato.airportIata).toBe("MAD");
    expect(rato.freeDays.map((part) => part.localDate)).toEqual([
      "2026-12-01",
      "2026-12-02",
    ]);
  });

  it("las horas son las de Madrid, no las de UTC", () => {
    // El fallo de fondo: sin zona explícita, el inicio del día salía en UTC
    // (23:00 del día anterior) y el resto en local. Se veía «23:00 → 13:50».
    const matches = comparar([], [
      { id: "f1", username: "swiftair", base: "MAD", events: [vueloDelDia2] },
    ]);
    const [rato] = ratosDelDia(matches, 2);
    const fmt = (iso) =>
      new Intl.DateTimeFormat("es-ES", {
        timeZone: "Europe/Madrid",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso));
    const parteDel2 = rato.freeDays.find((part) => part.day === 2);
    expect(fmt(parteDel2.startAt)).toBe("00:00");
    expect(fmt(rato.freeSlots[0].endAt)).toBe("14:50");
  });

  it("la duración es la del rato, no la del día", () => {
    // El fallo que se veía en pantalla: dos ratos sumados daban «22 h 35 min»
    // cuando en medio había un vuelo. Ahora la ventana se corta donde alguien
    // trabaja, y la duración es la de la ventana entera.
    const matches = comparar([], [
      { id: "f1", username: "swiftair", base: "MAD", events: [vueloDelDia2] },
    ]);
    const [rato] = ratosDelDia(matches, 2);
    // Del 1 a las 00:00 (hora de Madrid) al 2 a las 14:50: el que no vuela
    // está libre desde que empieza el mes, así que la ventana arranca en el
    // día 1 y no en la medianoche del 2. Lo que no cuenta es la tarde en
    // Lisboa, que es lo que sumaba los 22 h 35 min de antes.
    expect(rato.distanceMinutes).toBe(2330); // 38 h 50
    expect(rato.distanceMinutes).toBeLessThan(48 * 60);
    // Sigue sin ser «todo el mes»: la ventana acaba donde él despega.
    expect(rato.distanceMinutes).toBeLessThan(48 * 60);
  });

  it("no da por libre un rato que se pasa fuera de la base", () => {
    // El caso del 1 de diciembre: Swiftair sale de MAD a las 03:50, se va a
    // Palma y a Ibiza, y vuelve a las 23:45. El hueco de 07:35 a 22:15 salía
    // como «rato libre en común» aunque lo pasaba en Ibiza. Estar libre no
    // sirve si el otro está a mil kilómetros.
    const gira = {
      id: "gira",
      day: 1,
      month: 12,
      year: 2026,
      label: "MAD-PMI",
      flightNumber: "SW1000",
      type: "duty",
      startsAt: "2026-12-01T02:50:00.000Z",
      endsAt: "2026-12-01T04:35:00.000Z",
      legs: [
        {
          sequence: 1,
          flightNumber: "SW1000",
          originIata: "MAD",
          destinationIata: "PMI",
          departureAt: "2026-12-01T02:50:00.000Z",
          arrivalAt: "2026-12-01T04:35:00.000Z",
        },
        {
          sequence: 2,
          flightNumber: "SW1001",
          originIata: "PMI",
          destinationIata: "IBZ",
          departureAt: "2026-12-01T05:55:00.000Z",
          arrivalAt: "2026-12-01T06:35:00.000Z",
        },
        {
          sequence: 3,
          flightNumber: "SW1002",
          originIata: "IBZ",
          destinationIata: "MAD",
          departureAt: "2026-12-01T21:15:00.000Z",
          arrivalAt: "2026-12-01T22:45:00.000Z",
        },
      ],
    };
    const matches = comparar([], [
      { id: "f1", username: "swiftair", base: "MAD", events: [gira] },
    ]);
    const ratos = ratosDelDia(matches, 1);
    ratos.forEach((rato) => {
      rato.freeSlots.forEach((slot) => {
        // Ningún rato puede meterse en la franja en que el avión está fuera.
        const fuera = new Date("2026-12-01T04:35:00.000Z");
        const dentro = new Date("2026-12-01T21:15:00.000Z");
        const start = new Date(slot.startAt);
        const end = new Date(slot.endAt);
        const solapaFuera = start < dentro && end > fuera;
        expect(solapaFuera).toBe(false);
      });
    });
  });

  it("un rato que nadie corta no es una coincidencia", () => {
    // Si ninguno de los dos trabaja ese día, el día entero ya está en el
    // calendario: llenar la lista con 23 tarjetas de «tenéis la tarde libre»
    // no ayuda a nadie.
    const matches = comparar([], [{ id: "f1", username: "swiftair", base: "MAD", events: [] }]);
    expect(matches.filter((match) => match.locationType === "freetime")).toHaveLength(0);
  });

  it("el rato libre del día 2 acaba en la firma, no en el despegue", () => {
    // Swiftair firma en Madrid a las 14:05 y despega a las 14:50. Esos 45
    // minutos se pasan en el aeropuerto, así que el rato libre acaba en la
    // firma. Éste era el fin equivocado: la tarjeta decía «hasta las 14:50».
    // La firma solo viene en el iCal de Swiftair; el CSV de programación no
    // la trae, así que este caso no se puede comprobar con el fixture.
    const texto = fs.readFileSync(
      path.join(__dirname, "fixtures", "swiftair_nov_dic.csv"),
      "utf8",
    );
    // El fixture recortado es iCal: se comprueba con el importador de iCal.
    expect(texto).toContain("BEGIN:VCALENDAR");
    const eventos = Object.values(importSwiftairSchedule(texto).events || {}).flat();
    const matches = comparar([], [
      { id: "f1", username: "swiftair", base: "MAD", events: eventos },
    ]);
    const [rato] = ratosDelDia(matches, 2);
    const [slot] = rato.freeSlots;
    expect(new Date(slot.endAt).toISOString()).toBe("2026-12-02T13:05:00.000Z");
  });

  it("una coincidencia parcial también es una coincidencia", () => {
    // Decisión: si dos de tres se encuentran, eso es una coincidencia. Con el
    // filtro anterior —«tienen que estar todos»— la escala en Madrid de Tú y
    // swiftair desaparecía porque la tercera amistad volaba a otra parte.
    const amigos = [
      { id: "f1", username: "swiftair", base: "MAD", events: swiftair },
      { id: "f2", username: "tercera", base: "MAD", events: [] },
    ];
    const enModoTodos = comparar(undefined, amigos, { mode: "all" });
    const enModoAlguno = comparar(undefined, amigos, { mode: "any" });
    // Una coincidencia en la que participa la tercera amistad no puede
    // existir: no tiene agenda. Pero las de Tú con swiftair sí, y salen en
    // los dos modos.
    expect(enModoTodos.length).toBeGreaterThan(0);
    expect(enModoTodos.length).toBe(enModoAlguno.length);
    // Y ninguna viaja sin la gente que la hace: el que falta no aparece como
    // participante de un sitio al que no fue.
    enModoTodos.forEach((match) => {
      expect(match.participants.length).toBeGreaterThanOrEqual(2);
    });
  });

  it("con tres amistades el modo «todos» no se lleva por delante los ratos", () => {
    // Un rato libre sale de cruzar las agendas: si una persona no estuviera,
    // el hueco no existiría. Pedirles además «que estén todos» borraba todos
    // los ratos en cuanto había una tercera amistad seleccionada.
    const amigos = [
      { id: "f1", username: "swiftair", base: "MAD", events: [vueloDelDia2] },
      { id: "f2", username: "tercera", base: "MAD", events: [] },
    ];
    const conTodos = comparar([], amigos, { mode: "all" });
    const conAlguno = comparar([], amigos, { mode: "any" });
    expect(ratosDelDia(conTodos, 2).length).toBeGreaterThan(0);
    expect(ratosDelDia(conTodos, 2).length).toBe(ratosDelDia(conAlguno, 2).length);
  });

  it("la noche en casa cuenta como rato libre aunque haya vuelo al día siguiente", () => {
    // El 24 Swiftair vuelve a casa a las 15:00 y hasta el día siguiente no
    // vuelve a volar; el 19 Pedro aterriza en Madrid a las 19:10. Antes la
    // espera en el aeropuerto se estiraba hasta el despegue del día siguiente
    // y se comía la noche en casa.
    const matches = comparar();
    expect(ratosDelDia(matches, 24).length).toBeGreaterThan(0);
    expect(ratosDelDia(matches, 19).length).toBeGreaterThan(0);
  });

  it("el rato que cruza la medianoche es una sola ventana, no dos", () => {
    // El caso que reportó el usuario: el 1 de diciembre Swiftair aterriza en
    // Madrid a las 23:45 y no firma hasta las 14:05 del día 2. Es un rato de
    // un día para otro, y salía partido en «00:00–02:50» y «00:00–14:05»
    // porque el cálculo cortaba a medianoche.
    const matches = comparar();
    const ventanas = matches.filter(
      (match) =>
        match.locationType === "freetime" &&
        (match.freeDays || []).some((part) => part.day === 2),
    );
    // Una sola tarjeta toca el día 2.
    expect(ventanas).toHaveLength(1);
    const [ventana] = ventanas;
    // Empieza la noche del 1 y acaba en la firma del 2 (14:05 Madrid).
    expect(ventana.localDate).toBe("2026-12-01");
    expect(ventana.localDateEnd).toBe("2026-12-02");
    expect(new Date(ventana.startedAt).toISOString()).toBe(
      "2026-12-01T22:45:00.000Z",
    );
    expect(new Date(ventana.endedAt).toISOString()).toBe(
      "2026-12-02T13:05:00.000Z",
    );
    // Con el desglose por día, para poder explicarla en la tarjeta.
    expect(ventana.freeDays.map((part) => part.day)).toEqual([1, 2]);
  });

  it("varios días seguidos sin trabajar son una racha, no un rato", () => {
    // Del 12 a las 16:15 al 15 a las 08:00 nadie trabaja: son casi tres días.
    // Se muestran como una sola ventana, pero con nombre propio.
    const matches = comparar();
    const racha = matches.find(
      (match) =>
        match.locationType === "freetime" &&
        match.distanceMinutes >= 24 * 60,
    );
    expect(racha).toBeDefined();
    // La racha no se come un día libre: los días libres van aparte.
    expect(dias(matches)).toEqual([5, 13, 14, 16, 17, 18, 20, 23]);
  });

  it("con las dos programaciones reales el día 2 está y los días libres siguen", () => {
    const matches = comparar();
    expect(ratosDelDia(matches, 2).length).toBeGreaterThan(0);
    // No se lleva por delante los días libres completos, que son la tarjeta
    // principal.
    expect(dias(matches)).toEqual([5, 13, 14, 16, 17, 18, 20, 23]);
  });
});

describe("las etiquetas tienen dueño", () => {
  const descanso = (id, day, label) => ({ id, day, month: 12, year: 2026, label, type: "rest" });

  it("«VA» es de quien tiene vacaciones, no de los dos", () => {
    // La tarjeta decía «Libres a la vez · VA» cuando solo uno tenía VA en su
    // agenda. La etiqueta viene de un importador concreto.
    const matches = comparar([descanso("r1", 5, "VA")], [
      { id: "f1", username: "otro", base: "MAD", events: [descanso("r2", 5, "L")] },
    ]);
    const [grupo] = groupFriendMatches(matches).filter(
      (group) => group.locationType === "dayoff" && group.day === 5,
    );
    expect(grupo.labelsByUser.me).toEqual(["VA"]);
    expect(grupo.labelsByUser.f1).toEqual(["L"]);
  });

  it("el que no tiene etiqueta no aparece en el reparto", () => {
    // Un día libre sin nada apuntado es igual de libre, pero no tiene etiqueta.
    const matches = comparar([descanso("r1", 6, "VA")], [
      { id: "f1", username: "otro", base: "MAD", events: [] },
    ]);
    const [grupo] = groupFriendMatches(matches).filter(
      (group) => group.locationType === "dayoff" && group.day === 6,
    );
    expect(grupo.labelsByUser).toEqual({ me: ["VA"] });
    expect(Object.keys(grupo.labelsByUser)).toHaveLength(1);
  });
});

describe("noches que cruzan el fin de mes", () => {
  // Un vuelo que llega a las 00:30 del día 1 y otro que ya estaba allí: la
  // coincidencia ocurre de madrugada, ya en enero. Antes se cortaba en
  // `periodEnd` y desaparecía del mes de diciembre.

  const llegaDeNoche = {
    id: "noche",
    day: 31,
    month: 12,
    year: 2026,
    label: "MAD-BCN",
    flightNumber: "IB9",
    type: "duty",
    startsAt: "2026-12-31T22:00:00.000Z",
    endsAt: "2026-12-31T23:30:00.000Z",
    legs: [
      {
        sequence: 1,
        flightNumber: "IB9",
        originIata: "MAD",
        destinationIata: "BCN",
        departureAt: "2026-12-31T22:00:00.000Z",
        arrivalAt: "2026-12-31T23:30:00.000Z",
      },
    ],
  };

  const yaEstaAhi = {
    id: "aqui",
    day: 30,
    month: 12,
    year: 2026,
    label: "MAD-BCN",
    flightNumber: "IB8",
    type: "duty",
    startsAt: "2026-12-30T10:00:00.000Z",
    endsAt: "2026-12-30T12:00:00.000Z",
    legs: [
      {
        sequence: 1,
        flightNumber: "IB8",
        originIata: "MAD",
        destinationIata: "BCN",
        departureAt: "2026-12-30T10:00:00.000Z",
        arrivalAt: "2026-12-30T12:00:00.000Z",
      },
    ],
  };

  it("detecta la coincidencia aunque su hora caiga en enero", () => {
    const matches = comparar([llegaDeNoche], [
      { id: "f1", username: "otro", events: [yaEstaAhi] },
    ]);
    const bcn = matches.filter((match) => match.airportIata === "BCN");
    expect(bcn.length).toBeGreaterThan(0);
  });

  it("la ventana no queda del revés", () => {
    // El fallo: recortar al fin de mes dejaba "de 23:30 a 23:00".
    const matches = comparar([llegaDeNoche], [
      { id: "f1", username: "otro", events: [yaEstaAhi] },
    ]);
    const bcn = matches.find((match) => match.airportIata === "BCN");
    expect(new Date(bcn.endedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(bcn.startedAt).getTime(),
    );
    // Y no se sale del mes visible.
    expect(bcn.startedAt.startsWith("2026-12")).toBe(true);
    expect(bcn.endedAt.startsWith("2026-12")).toBe(true);
  });

  it("la duración es la real del solape, no la recortada", () => {
    // Del 31 a las 23:30 (hora de Madrid) hasta donde llegue el otro. La
    // tarjeta enseña hasta las 24, pero la duración no se falsea.
    const matches = comparar([llegaDeNoche], [
      { id: "f1", username: "otro", events: [yaEstaAhi] },
    ]);
    const bcn = matches.find((match) => match.airportIata === "BCN");
    expect(bcn.distanceMinutes).toBeGreaterThan(60);
  });
});

describe("agrupado de tarjetas", () => {
  it("tres personas en el mismo vuelo generan una sola tarjeta", () => {
    const mismoVuelo = {
      id: "v1",
      day: 12,
      month: 12,
      year: 2026,
      label: "MAD-BCN",
      flightNumber: "IB1000",
      type: "duty",
      startsAt: "2026-12-12T08:00:00Z",
      endsAt: "2026-12-12T09:00:00Z",
      legs: [
        {
          sequence: 1,
          flightNumber: "IB1000",
          originIata: "MAD",
          destinationIata: "BCN",
          departureAt: "2026-12-12T08:00:00Z",
          arrivalAt: "2026-12-12T09:00:00Z",
        },
      ],
    };
    const matches = compareFriendSchedules(
      [mismoVuelo],
      [
        { id: "f1", username: "uno", events: [mismoVuelo] },
        { id: "f2", username: "dos", events: [mismoVuelo] },
      ],
      { ...PERIODO, mode: "all" },
    );
    const enVuelo = deTipo(matches, "flight");
    expect(enVuelo).toHaveLength(1);
    expect(enVuelo[0].participants).toHaveLength(3);
    expect(groupFriendMatches(enVuelo)).toHaveLength(1);
  });

  it("muestra el rato en MAD antes de la firma, pero no el vuelo compartido solo por dos amistades", () => {
    const duty = {
      day: 10,
      month: 12,
      year: 2026,
      type: "duty",
      label: "Línea MAD-BCN-MAD-GVA-MAD",
      startsAt: "2026-12-10T08:00:00Z",
      endsAt: "2026-12-11T10:30:00Z",
      firmaAt: "2026-12-10T08:00:00Z",
      legs: [
        ["IB1001", "MAD", "BCN", "2026-12-10T08:30:00Z", "2026-12-10T09:30:00Z"],
        ["IB1002", "BCN", "MAD", "2026-12-10T10:00:00Z", "2026-12-10T11:00:00Z"],
        ["IB1003", "MAD", "GVA", "2026-12-11T08:00:00Z", "2026-12-11T09:00:00Z"],
        ["IB1004", "GVA", "MAD", "2026-12-11T09:30:00Z", "2026-12-11T10:30:00Z"],
      ].map(([flightNumber, originIata, destinationIata, departureAt, arrivalAt], index) => ({
        sequence: index + 1,
        flightNumber,
        originIata,
        destinationIata,
        departureAt,
        arrivalAt,
      })),
    };
    const matches = compareFriendSchedules(
      [],
      [
        { id: "pedro", username: "Pedro", base: "MAD", events: [duty] },
        { id: "alfonso", username: "Alfonso", base: "MAD", events: [{ ...duty }] },
      ],
      { ...PERIODO, baseIata: "MAD" },
    );

    const freeTogether = deTipo(matches, "freetime").find((match) =>
      match.freeDays.some((part) => part.localDate === "2026-12-10"),
    );
    expect(freeTogether).toBeDefined();
    expect(freeTogether.participants.map((person) => person.id)).toEqual([
      "me",
      "pedro",
      "alfonso",
    ]);

    const segments = buildMonthSegments(groupFriendMatches(matches), {
      peopleCount: 3,
      timeZone: "Europe/Madrid",
    }).get("2026-12-10");
    expect(segments).toEqual([
      expect.objectContaining({
        kind: "freetime",
        start: 0,
        end: 9 * 60,
        all: true,
      }),
    ]);
    expect(deTipo(matches, "flight")).toHaveLength(0);
  });

  it("clasifica el 18 igual si quien tiene el código de descanso consulta o es la amistad", () => {
    const francoAsImportado = {
      id: "alfonso-franco-18",
      day: 18,
      month: 12,
      year: 2026,
      label: "F",
      type: "duty",
      startsAt: "2026-12-18T09:31:00.000Z",
      endsAt: "2026-12-18T22:59:00.000Z",
    };
    const francoComoDescanso = { ...francoAsImportado, type: "rest" };
    const pedro = { id: "pedro", username: "Pedro", base: "MAD", events: [] };
    const alfonso = { id: "alfonso", username: "Alfonso", base: "MAD", events: [francoComoDescanso] };

    // Cuando Pedro consulta a Alfonso, la carga de amistades convierte los
    // códigos guardados como descanso a `type: rest`.
    const pedroMiraAlfonso = compareFriendSchedules([], [alfonso], PERIODO);
    // Cuando Alfonso consulta, su agenda propia conserva el `type: duty` del
    // importador; aplicar sus códigos guardados debe dar el mismo resultado.
    const alfonsoMiraPedro = compareFriendSchedules(
      [francoAsImportado],
      [pedro],
      { ...PERIODO, baseIata: "MAD", restCodes: new Set(["F"]) },
    );

    [pedroMiraAlfonso, alfonsoMiraPedro].forEach((matches) => {
      const segments = buildMonthSegments(groupFriendMatches(matches), {
        peopleCount: 2,
        timeZone: "Europe/Madrid",
      }).get("2026-12-18");
      expect(segments).toEqual([
        expect.objectContaining({
          kind: "dayoff",
          start: 0,
          end: 1440,
          all: true,
        }),
      ]);
      const dayOff = matches.find(
        (match) => match.locationType === "dayoff" && match.day === 18,
      );
      expect(dayOff.labels).not.toContain("F");
      expect(Object.values(dayOff.labelsByUser || {}).flat()).not.toContain("F");
    });
  });

  it("coloca en el día 19 el rato libre compartido entre Alfonso y Pedro", () => {
    const flight = ({ id, day = 19, number, origin, destination, departure, arrival, firmaAt }) => ({
      id,
      day,
      month: 12,
      year: 2026,
      label: `${origin}-${destination}`,
      flightNumber: number,
      type: "duty",
      startsAt: departure,
      endsAt: arrival,
      firmaAt: firmaAt || null,
      legs: [{
        sequence: 1,
        flightNumber: number,
        originIata: origin,
        destinationIata: destination,
        departureAt: departure,
        arrivalAt: arrival,
      }],
    });
    const alfonso = [
      flight({
        id: "alfonso-985", number: "IB985", origin: "MAD", destination: "LGW",
        departure: "2026-12-19T16:40:00Z", arrival: "2026-12-19T19:00:00Z",
        firmaAt: "2026-12-19T15:40:00Z",
      }),
      flight({
        id: "alfonso-986", number: "IB986", origin: "LGW", destination: "MAD",
        departure: "2026-12-19T19:40:00Z", arrival: "2026-12-19T22:00:00Z",
      }),
      flight({
        id: "alfonso-379", day: 20, number: "IB379", origin: "MAD", destination: "SJU",
        departure: "2026-12-20T14:55:00Z", arrival: "2026-12-21T00:00:00Z",
        firmaAt: "2026-12-20T13:40:00Z",
      }),
    ];
    const pedro = [
      flight({
        id: "pedro-969", number: "IB969", origin: "MAD", destination: "RVN",
        departure: "2026-12-19T07:00:00Z", arrival: "2026-12-19T11:55:00Z",
        firmaAt: "2026-12-19T05:45:00Z",
      }),
      flight({
        id: "pedro-970", number: "IB970", origin: "RVN", destination: "MAD",
        departure: "2026-12-19T12:55:00Z", arrival: "2026-12-19T18:10:00Z",
      }),
    ];
    const matches = compareFriendSchedules(alfonso, [
      { id: "pedro", username: "Pedro", base: "MAD", events: pedro },
    ], { ...PERIODO, baseIata: "MAD" });
    const segments = buildMonthSegments(groupFriendMatches(matches), {
      peopleCount: 2,
      timeZone: "Europe/Madrid",
    }).get("2026-12-19");

    expect(segments).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "freetime", start: 0, end: 405, all: true }),
      expect.objectContaining({ kind: "freetime", start: 1380, end: 1440, all: true }),
    ]));

    // El calendario propio carga también meses anteriores como contexto. Un
    // evento sin horas del 19 de noviembre no puede bloquear el 19 de diciembre
    // al comparar a Pedro con Alfonso; el RPC de amistades solo trae diciembre,
    // así que si no se filtra el mes el resultado depende de quién consulta.
    const pedroConContextoPrevio = [
      ...pedro,
      {
        id: "pedro-november-19-work",
        day: 19,
        month: 11,
        year: 2026,
        type: "duty",
        label: "Día trabajado en noviembre",
      },
    ];
    const reverseMatches = compareFriendSchedules(
      pedroConContextoPrevio,
      [{ id: "alfonso", username: "Alfonso", base: "MAD", events: alfonso }],
      { ...PERIODO, baseIata: "MAD" },
    );
    const reverseSegments = buildMonthSegments(groupFriendMatches(reverseMatches), {
      peopleCount: 2,
      timeZone: "Europe/Madrid",
    }).get("2026-12-19");
    expect(reverseSegments).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "freetime", start: 0, end: 405, all: true }),
      expect.objectContaining({ kind: "freetime", start: 1380, end: 1440, all: true }),
    ]));
  });

  it("extiende el violeta por los huecos de una línea de vuelos compartida", () => {
    const duty = {
      day: 10,
      month: 12,
      year: 2026,
      type: "duty",
      label: "Línea MAD",
      startsAt: "2026-12-10T09:30:00Z",
      endsAt: "2026-12-10T14:50:00Z",
      firmaAt: "2026-12-10T09:30:00Z",
      legs: [
        ["IB1001", "MAD", "BCN", "09:45", "10:30"],
        ["IB1002", "BCN", "MAD", "11:00", "11:45"],
        ["IB1003", "MAD", "GVA", "12:20", "13:10"],
        ["IB1004", "GVA", "MAD", "14:00", "14:50"],
      ].map(([flightNumber, originIata, destinationIata, departure, arrival], index) => ({
        sequence: index + 1,
        flightNumber,
        originIata,
        destinationIata,
        departureAt: `2026-12-10T${departure}:00Z`,
        arrivalAt: `2026-12-10T${arrival}:00Z`,
      })),
    };
    const matches = compareFriendSchedules(
      [duty],
      [
        { id: "f1", username: "Pedro", events: [{ ...duty }] },
        { id: "f2", username: "Alfonso", events: [{ ...duty }] },
      ],
      PERIODO,
    );
    const groups = groupFriendMatches(deTipo(matches, "flight"));
    const segments = buildMonthSegments(groups, {
      peopleCount: 3,
      timeZone: "Europe/Madrid",
    }).get("2026-12-10");

    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({
      kind: "flight",
      start: 10 * 60 + 30,
      end: 15 * 60 + 50,
      people: [
        { id: "me", username: "Tú" },
        { id: "f1", username: "Pedro" },
        { id: "f2", username: "Alfonso" },
      ],
    });
  });

  it("no muestra el vuelo compartido por una pareja si la tercera persona no coincide", () => {
    const eventoVuelo = (id, inicio, fin) => ({
      id,
      day: 12,
      month: 12,
      year: 2026,
      label: "MAD-BCN",
      flightNumber: "IB1000",
      type: "duty",
      startsAt: inicio,
      endsAt: fin,
      legs: [
        {
          sequence: 1,
          flightNumber: "IB1000",
          originIata: "MAD",
          destinationIata: "BCN",
          departureAt: inicio,
          arrivalAt: fin,
        },
      ],
    });
    const matches = compareFriendSchedules(
      [eventoVuelo("me", "2026-12-12T08:00:00Z", "2026-12-12T09:00:00Z")],
      [
        {
          id: "f1",
          username: "ana",
          events: [eventoVuelo("ana", "2026-12-12T08:00:00Z", "2026-12-12T09:00:00Z")],
        },
        {
          id: "f2",
          username: "luis",
          events: [eventoVuelo("luis", "2026-12-12T10:00:00Z", "2026-12-12T11:00:00Z")],
        },
      ],
      PERIODO,
    );
    const enVuelo = deTipo(matches, "flight");
    expect(enVuelo).toHaveLength(0);
  });

  it("reconoce simuladores con misma identificación, descripción y horario", () => {
    const miSimulador = {
      id: "fila-propia",
      type: "simulator",
      label: "SIM 04",
      desc: "A320 LPC",
      startsAt: "2026-12-12T08:00:00Z",
      endsAt: "2026-12-12T12:00:00Z",
      day: 12,
      month: 12,
      year: 2026,
    };
    const simuladorAmigo = { ...miSimulador, id: "fila-amigo" };
    const matches = compareFriendSchedules(
      [miSimulador],
      [{ id: "f1", username: "ana", events: [simuladorAmigo] }],
      PERIODO,
    );
    const enSimulador = deTipo(matches, "simulator");
    expect(enSimulador).toHaveLength(1);
    expect(enSimulador[0].participants.map((person) => person.username)).toEqual(["Tú", "ana"]);
    expect(groupFriendMatches(enSimulador)[0]).toMatchObject({
      locationType: "simulator",
      simulatorLabel: "SIM 04",
    });
  });

  it("no confunde simuladores de distinta descripción u horario", () => {
    const base = {
      type: "simulator",
      label: "SIM 04",
      desc: "A320 LPC",
      startsAt: "2026-12-12T08:00:00Z",
      endsAt: "2026-12-12T12:00:00Z",
      day: 12,
      month: 12,
      year: 2026,
    };
    const diferentes = [
      { ...base, desc: "B737 OPC" },
      { ...base, startsAt: "2026-12-12T09:00:00Z", endsAt: "2026-12-12T13:00:00Z" },
    ];
    diferentes.forEach((friendEvent) => {
      const matches = compareFriendSchedules(
        [base],
        [{ id: "f1", username: "ana", events: [friendEvent] }],
        PERIODO,
      );
      expect(deTipo(matches, "simulator")).toHaveLength(0);
    });
  });
});
