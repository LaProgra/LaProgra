import { getAirportCity } from "./airports";
import { isWorkEvent } from "./scheduleAnalysis";
import { flightSegments } from "./flightSegments";
import { getDateInTimeZone, zonedDateTimeToUtc } from "./timeZone";

// Coincidencias entre dos programaciones.
//
// Esto vivía dentro de scheduleService.js, mezclado con Supabase, y el
// resultado tenía tres problemas que se veían con datos reales:
//
//   1. Contaba como coincidencia que dos personas estuvieran en su base. En un
//      mes salían siete "coincidencias en Madrid" que eran, simplemente, no
//      volar. Aquí la base no genera presencia: si no sabemos dónde está
//      alguien, no se inventa.
//   2. "Misma ciudad" valía lo mismo que "mismo aeropuerto". ORY y CDG son los
//      dos París, pero hay 30 km y dos terminales de por medio.
//   3. No existían los días libres en común, que es lo que de verdad se busca
//      cuando alguien abre esta pantalla.
//   4. Estar en casa no es una escala. Si alguien aterriza en su base y no
//      vuelve a volar hasta dentro de dos semanas, tenía una presencia de
//      diecinueve días «en el aeropuerto» y cada visita del otro era una
//      coincidencia. En un mes eran cinco tarjetas de «escala en Madrid» que no
//      eran más que los dos viviendo donde viven.
//
// El módulo es puro: no toca Supabase ni la base de datos, así que se puede
// probar con programaciones de verdad sin levantar nada.

/** Las categorías de coincidencia. La clave coincide con `locationType`. */
export const MATCH_CATEGORIES = {
  flight: "En vuelo",
  airport: "Escala",
  city: "En ciudad",
  dayoff: "Día libre",
};

// Cuánto solape hace falta para considerar que dos personas coinciden.
//
// En el aeropuerto, poco: si los dos están en la misma terminal a la vez, ya
// se ven. En la ciudad, tampoco mucho más: el usuario prefiere ver el café
// entre escalas antes que perdérselo, y el ruido de la base ya no existe.
const MIN_AIRPORT_MINUTES = 1;
const MIN_CITY_MINUTES = 30;

// Dos aeropuertos de la misma ciudad no son la misma cosa, pero se avisa.
const WEAK_CONFIDENCE = "weak";
const CERTAIN_CONFIDENCE = "certain";
const REAL_CONFIDENCE = "real";

const normalizeIata = (value) => {
  const normalized = String(value || "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(normalized) ? normalized : null;
};

const normalizeFlightNumber = (value) =>
  String(value || "").toUpperCase().replace(/\s/g, "");

const cityKeyOf = (iata) =>
  (getAirportCity(iata) || "").trim().toLocaleLowerCase("es");

const eventKeyOf = (event) =>
  event?.id || `${event?.year}-${event?.month}-${event?.day}-${event?.label || "event"}`;

const overlaps = (left, right) =>
  Math.min(left.endAt, right.endAt) > Math.max(left.startAt, right.startAt);

// Margen que se deja mirar más allá del fin del mes.
//
// Una presencia que cruza la medianoche del último día (vuelo que llega a las
// 01:00 del día 1, escala que sigue de madrugada) se cortaba en `periodEnd` y
// desaparecía. Se calcula con este margen y se recorta al pintar, para que la
// coincidencia exista aunque su hora caiga en el mes siguiente.
const OVERNIGHT_MS = 24 * 60 * 60 * 1000;

/**
 * Presencias de una persona en el mes, por aeropuerto.
 *
 * Devuelve solo lo que se sabe: firma, y estancias en un aeropuerto entre la
 * llegada y la siguiente salida. **No** rellena los huecos hasta la base.
 */
function airportPresences(user, periodStart, periodEnd) {
  const flights = (user.events || [])
    .flatMap((event) =>
      flightSegments(event).map((segment, index) => ({
        ...segment,
        event,
        // La firma solo cuelga del primer tramo del evento.
        firmaAt: index === 0 && event.firmaAt ? new Date(event.firmaAt).getTime() : null,
        eventKey: eventKeyOf(event),
      })),
    )
    .filter(
      (flight) =>
        Number.isFinite(flight.departureAt) &&
        Number.isFinite(flight.arrivalAt) &&
        flight.arrivalAt > flight.departureAt,
    )
    .sort((left, right) => left.departureAt - right.departureAt);

  const presences = [];
  // Se mira hasta OVERNIGHT_MS más allá del fin del mes para no partir las
  // noches; el recorte final lo hace `compareFriendSchedules`.
  const limiteDuro = periodEnd + OVERNIGHT_MS;
  const push = (kind, iata, startAt, endAt, flight) => {
    const airportIata = normalizeIata(iata);
    if (!airportIata) return;
    const start = Math.max(startAt, periodStart);
    const end = Math.min(endAt, limiteDuro);
    if (!(end > start)) return;
    presences.push({
      kind,
      airportIata,
      startAt: start,
      endAt: end,
      event: flight.event,
      eventKey: flight.eventKey,
      user,
      flightNumber: normalizeFlightNumber(flight.flightNumber),
      // `connection` marca que se está de paso. Sin esto, «vive en Madrid» y
      // «está de escala en Madrid» son lo mismo.
      context: flight.context || "connection",
    });
  };

  const homeIata = normalizeIata(user.base);

  // Firmas que ya quedan representadas por la llegada anterior. Pasa cuando se
  // llega a la base y se sigue volando desde ella: la persona está en el
  // aeropuerto desde que aterriza, no desde que firma.
  const firmasCubiertas = new Set();
  flights.forEach((flight, index) => {
    if (index === 0 || homeIata === null) return;
    const anterior = flights[index - 1];
    if (
      normalizeIata(anterior.destinationIata) === homeIata &&
      normalizeIata(flight.originIata) === homeIata
    ) {
      firmasCubiertas.add(index);
    }
  });

  flights.forEach((flight, index) => {
    const siguiente = flights[index + 1];

    // La firma es presencial en el origen del vuelo.
    if (
      flight.firmaAt !== null &&
      flight.firmaAt < flight.departureAt &&
      !firmasCubiertas.has(index)
    ) {
      push("firma", flight.originIata, flight.firmaAt, flight.departureAt, flight);
    }

    // ── Dónde se está después de aterrizar ──
    //
    // Si el avión aterriza en la base, la persona se va a casa: entre ese
    // aterrizaje y su próximo vuelo no está en la terminal. Esto era lo que
    // convertía «Iberia no vuelve a volar hasta el 19» en una presencia de
    // diecinueve días en el aeropuerto de Madrid, y en cinco tarjetas de
    // «escala en Madrid» cada vez que el otro pasaba por allí.
    //
    // La excepción es la conexión: si el siguiente vuelo despega del mismo
    // aeropuerto, se está allí esperando, y eso sí cuenta.
    const destino = normalizeIata(flight.destinationIata);
    if (homeIata !== null && destino === homeIata) {
      if (!siguiente || normalizeIata(siguiente.originIata) !== homeIata) return;
      // El contexto lo pone el vuelo que acaba de llegar: la espera empieza al
      // aterrizar, no cuando sale el siguiente.
      push("connection", destino, flight.arrivalAt, siguiente.departureAt, {
        ...flight,
        context: "connection",
      });
      return;
    }

    // Fuera de la base se está allí hasta la siguiente salida (o el final del
    // mes, más el margen de madrugada).
    const salidaSiguiente = siguiente?.departureAt ?? limiteDuro;
    push("arrival", destino, flight.arrivalAt, salidaSiguiente, {
      ...flight,
      context: "connection",
    });
  });

  return presences;
}

/**
 * Días en los que una persona no trabaja.
 *
 * Se recorre el mes entero, no solo los días con eventos: un día sin nada
 * programado también es libre. El día se calcula en la zona del calendario,
 * que es la que ve el usuario.
 *
 * @returns {Map<number, { day: number, events: object[] }>} día -> eventos de ese día
 */
function freeDaysOf(user, year, month, timeZone) {
  const daysInMonth = new Date(year, month, 0).getDate();
  const trabajados = new Set();

  (user.events || []).forEach((event) => {
    if (!isWorkEvent(event)) return;
    // Un evento puede cruzar de día: se marca cada día que toca.
    const dates = [];
    if (event.startsAt) {
      dates.push(getDateInTimeZone(timeZone, event.startsAt));
      if (event.endsAt) {
        // El final es exclusivo: un evento que acaba a las 00:00 no trabaja el
        // día siguiente.
        dates.push(getDateInTimeZone(timeZone, new Date(new Date(event.endsAt).getTime() - 1)));
      }
    } else if (event.year && event.month && event.day) {
      dates.push({ year: event.year, month: event.month, day: event.day });
    }
    dates.forEach(({ year: y, month: m, day: d }) => {
      if (y === year && m === month) trabajados.add(d);
    });
  });

  const libres = new Map();
  for (let day = 1; day <= daysInMonth; day += 1) {
    if (!trabajados.has(day)) libres.set(day, []);
  }
  // Se adjuntan los eventos del día que no son de trabajo, para poder decir
  // "libre (vacaciones)" en vez de un número pelado.
  (user.events || []).forEach((event) => {
    if (isWorkEvent(event)) return;
    // Los eventos de descanso del importador no traen hora: solo `day`. Sin
    // este caso acabarían todos en el día 1.
    const day = event.startsAt
      ? getDateInTimeZone(timeZone, event.startsAt).day
      : Number(event.day);
    if (libres.has(day)) libres.get(day).push(event);
  });
  return libres;
}

/**
 * Coincidencias entre la programación propia y las de varias amistades.
 *
 * @param {object[]} currentEvents eventos de la persona
 * @param {Array<{ id: string, username: string, base?: string, events: object[] }>} friendUsers
 * @param {object} options
 * @param {"all"|"selected"} [options.mode]
 * @param {number} options.month
 * @param {number} options.year
 * @param {string} [options.baseIata] base de la persona (no se usa para inventar presencia)
 * @param {string} [options.timeZone]
 * @returns {object[]} coincidencias, ordenadas por fecha
 */
export function compareFriendSchedules(currentEvents, friendUsers, options = {}) {
  const { month, year } = options;
  const timeZone = options.timeZone || "Europe/Madrid";
  const periodStart = new Date(
    zonedDateTimeToUtc({ year, month, day: 1 }, "00:00", timeZone),
  ).getTime();
  const nextMonth = new Date(Date.UTC(year, month, 1));
  const periodEnd = new Date(
    zonedDateTimeToUtc(
      { year: nextMonth.getUTCFullYear(), month: nextMonth.getUTCMonth() + 1, day: 1 },
      "00:00",
      timeZone,
    ),
  ).getTime();

  const users = [
    { id: "me", username: "Tú", base: options.baseIata, events: currentEvents || [] },
    ...(friendUsers || []),
  ];
  const people = users.map((user) => ({
    user,
    presences: airportPresences(user, periodStart, periodEnd),
    freeDays: freeDaysOf(user, year, month, timeZone),
  }));

  const matches = [];
  const seen = new Map();
  const add = (candidate) => {
    const existing = seen.get(candidate.key);
    // Si el mismo par y el mismo sitio se repiten, se queda el tramo más largo.
    if (!existing || existing.distanceMinutes < candidate.distanceMinutes) {
      seen.set(candidate.key, candidate);
    }
  };

  for (let index = 0; index < people.length; index += 1) {
    for (let next = index + 1; next < people.length; next += 1) {
      const left = people[index];
      const right = people[next];
      const pairKey = [left.user.id, right.user.id].sort().join("|");

      // ── Aeropuerto ──
      left.presences.forEach((a) => {
        right.presences.forEach((b) => {
          if (a.airportIata !== b.airportIata) return;
          const startAt = Math.max(a.startAt, b.startAt);
          const endAt = Math.min(a.endAt, b.endAt);
          const minutes = Math.round((endAt - startAt) / 60000);
          if (minutes < MIN_AIRPORT_MINUTES) return;
          // Para pintar, la ventana no se sale del mes, pero el recorte no
          // puede dejarla del revés: un solape que empieza a las 23:30 del 31 y
          // sigue en enero se pinta desde las 23:30 hasta el final del día, no
          // de 23:30 a 23:00.
          const visibleStart = Math.max(startAt, periodStart);
          const visibleEnd = Math.max(visibleStart, Math.min(endAt, periodEnd));
          // Compartir el mismo vuelo se cuenta como "en vuelo", no como escala.
          const sameFlight =
            a.flightNumber &&
            a.flightNumber === b.flightNumber &&
            a.event?.year === b.event?.year &&
            a.event?.month === b.event?.month &&
            a.event?.day === b.event?.day;
          if (sameFlight) return;

          // Una escala necesita a alguien de paso. Dos personas en el mismo
          // aeropuerto porque las dos viven allí no es una escala: es la
          // ciudad. Eso ya lo cuenta el calendario, y aquí sería ruido.
          //
          // La excepción es la conexión: si alguien llega y sigue volando, está
          // de paso aunque el aeropuerto sea su base.
          const dePaso =
            a.airportIata !== normalizeIata(left.user.base) &&
            b.airportIata !== normalizeIata(right.user.base);
          if (!dePaso) return;

          add({
            // La ventana se recorta al mes: una noche que acaba el día 1 a las
            // 01:00 se enseña como lo que es, pero sin salirse del calendario.
            key: `operational_airport|${pairKey}|${a.airportIata}|${startAt}|${a.eventKey}|${b.eventKey}`,
            type: "operational_airport",
            locationType: "airport",
            confidence: CERTAIN_CONFIDENCE,
            airportIata: a.airportIata,
            airportCity: getAirportCity(a.airportIata),
            city: getAirportCity(a.airportIata) || a.airportIata,
            startedAt: new Date(visibleStart).toISOString(),
            endedAt: new Date(visibleEnd).toISOString(),
            // La duración es la real del solape, no la recortada: si la noche
            // sigue en enero, "dura 2 h" es cierto aunque se pinte hasta las 24.
            distanceMinutes: minutes,
            participants: [a, b].map((presence) => participantOf(presence, startAt, "airport")),
            users: [left.user, right.user],
            events: [a.event, b.event],
          });
        });
      });

      // ── Misma ciudad, aeropuertos distintos ──
      // Se compara siempre "el que está de paso" con "el que está de base en
      // la ciudad": si los dos pasan por allí dos horas, la coincidencia es
      // real; si uno vive allí, también, y se avisa de que hay que moverse.
      left.presences.forEach((a) => {
        right.presences.forEach((b) => {
          if (a.airportIata === b.airportIata) return;
          const cityKey = cityKeyOf(a.airportIata);
          if (!cityKey || cityKey !== cityKeyOf(b.airportIata)) return;
          if (!overlaps(a, b)) return;
          const startAt = Math.max(a.startAt, b.startAt);
          const endAt = Math.min(a.endAt, b.endAt);
          const minutes = Math.round((endAt - startAt) / 60000);
          if (minutes < MIN_CITY_MINUTES) return;

          add({
            key: `city_overlap|${pairKey}|${cityKey}|${startAt}|${a.eventKey}|${b.eventKey}`,
            type: "city_overlap",
            locationType: "city",
            confidence: WEAK_CONFIDENCE,
            airportIata: null,
            airportCity: getAirportCity(a.airportIata) || a.airportIata,
            city: getAirportCity(a.airportIata) || a.airportIata,
            // Qué aeropuerto tiene cada uno: es la información que falta en
            // "los dos en París" cuando uno está en ORY y el otro en CDG.
            airports: [a.airportIata, b.airportIata],
            startedAt: new Date(startAt).toISOString(),
            endedAt: new Date(endAt).toISOString(),
            distanceMinutes: minutes,
            participants: [a, b].map((presence) => participantOf(presence, startAt, "city")),
            users: [left.user, right.user],
            events: [a.event, b.event],
          });
        });
      });
    }
  }

  // ── Días libres en común ──
  // Se generan por día, no por pareja: si tres personas libran el mismo día
  // es una sola coincidencia en la que participan las tres.
  const libresPorDia = new Map();
  people.forEach(({ user, freeDays }) => {
    freeDays.forEach((events, day) => {
      if (!libresPorDia.has(day)) libresPorDia.set(day, { users: [], events: [] });
      const entry = libresPorDia.get(day);
      entry.users.push(user);
      entry.events.push(...events);
    });
  });

  libresPorDia.forEach((entry, day) => {
    if (entry.users.length < 2) return;
    const startAt = new Date(
      zonedDateTimeToUtc({ year, month, day }, "00:00", timeZone),
    ).getTime();
    const startDate = new Date(Date.UTC(year, month - 1, day + 1));
    const endAt = new Date(
      zonedDateTimeToUtc(
        { year: startDate.getUTCFullYear(), month: startDate.getUTCMonth() + 1, day: startDate.getUTCDate() },
        "00:00",
        timeZone,
      ),
    ).getTime();
    const labels = [...new Set(entry.events.map((event) => String(event.label || "").trim()).filter(Boolean))];

    matches.push({
      type: "shared_day_off",
      locationType: "dayoff",
      confidence: REAL_CONFIDENCE,
      // El día del mes y su fecha local. `startedAt` es un instante UTC y en
      // Madrid el día 5 empieza a las 23:00 UTC del día 4: cortar el ISO por
      // ahí adelantaría todas las tarjetas un día.
      localDate: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      airportIata: null,
      airportCity: null,
      city: null,
      day,
      // La etiqueta que puso el importador ("VA - VACACIONES", "X"), si la hay.
      labels,
      startedAt: new Date(startAt).toISOString(),
      endedAt: new Date(endAt).toISOString(),
      distanceMinutes: Math.round((endAt - startAt) / 60000),
      participants: entry.users.map((user) => {
        const propias = entry.events.filter((event) => event === event && (user.events || []).includes(event));
        return {
          id: user.id,
          username: user.username,
          role: "free",
          event: propias[0] || null,
          at: new Date(startAt).toISOString(),
          presenceStartedAt: new Date(startAt).toISOString(),
          presenceEndedAt: new Date(endAt).toISOString(),
          continuedIntoMatch: false,
          flightNumber: "",
          route: "",
        };
      }),
      users: entry.users,
      events: entry.events,
    });
  });

  // ── En vuelo: mismo número, mismo origen, mismo destino y mismo día ──
  const flightGroups = new Map();
  people.forEach(({ user }) => {
    (user.events || []).forEach((event) => {
      flightSegments(event).forEach((segment) => {
        const number = normalizeFlightNumber(segment.flightNumber);
        if (!number) return;
        if (segment.arrivalAt <= periodStart || segment.departureAt >= periodEnd) return;
        const origin = normalizeIata(segment.originIata) || "";
        const destination = normalizeIata(segment.destinationIata) || "";
        const day = new Date(segment.departureAt).toISOString().slice(0, 10);
        const key = `${number}|${origin}|${destination}|${day}`;
        if (!flightGroups.has(key)) {
          flightGroups.set(key, { number, origin, destination, members: new Map() });
        }
        flightGroups.get(key).members.set(user.id, { user, segment, event });
      });
    });
  });

  flightGroups.forEach((group) => {
    if (group.members.size < 2) return;
    const members = [...group.members.values()];
    const startAt = Math.max(...members.map(({ segment }) => segment.departureAt));
    const endAt = Math.min(...members.map(({ segment }) => segment.arrivalAt));
    if (endAt <= startAt) return;
    const route =
      group.origin && group.destination ? `${group.origin}-${group.destination}` : "";
    matches.push({
      type: "same_flight",
      locationType: "flight",
      confidence: CERTAIN_CONFIDENCE,
      airportIata: null,
      airportCity: null,
      city: null,
      flightNumber: group.number,
      route,
      startedAt: new Date(startAt).toISOString(),
      endedAt: new Date(endAt).toISOString(),
      distanceMinutes: Math.round((endAt - startAt) / 60000),
      participants: members.map(({ user, segment, event }) => ({
        id: user.id,
        username: user.username,
        role: "flight",
        event,
        at: new Date(startAt).toISOString(),
        presenceStartedAt: new Date(segment.departureAt).toISOString(),
        presenceEndedAt: new Date(segment.arrivalAt).toISOString(),
        continuedIntoMatch: false,
        flightNumber: group.number,
        route,
      })),
      users: members.map(({ user }) => user),
      events: members.map(({ event }) => event),
    });
  });

  const all = [...seen.values(), ...matches];

  return all
    .filter((match) => {
      if (options.mode !== "all") return true;
      // Un día libre en común ya exige a dos personas por construcción: no se
      // le pide además que estén "todos", porque entonces el 1 de diciembre
      // (Iberia libra, Swiftair vuela) desaparecería y no hay dos personas
      // juntas ese día en ningún sentido.
      if (match.locationType === "dayoff") return true;
      return people.every(({ user }) =>
        match.users.some((matchUser) => matchUser.id === user.id),
      );
    })
    .sort((left, right) => new Date(left.startedAt) - new Date(right.startedAt));
}

function participantOf(presence, overlapStart, kind) {
  return {
    id: presence.user.id,
    username: presence.user.username,
    role: presence.kind,
    event: presence.event,
    at: new Date(overlapStart).toISOString(),
    presenceStartedAt: new Date(presence.startAt).toISOString(),
    presenceEndedAt: new Date(presence.endAt).toISOString(),
    continuedIntoMatch: presence.startAt < overlapStart,
    flightNumber: presence.flightNumber || "",
    route: presence.event?.label || "",
    airportIata: presence.airportIata,
    kind,
    startEvent: presence.event,
  };
}

/**
 * Agrupa coincidencias por día y sitio, para no repetir la misma tarjeta.
 *
 * Los días libres se agrupan por día y los vuelos por número, así tres
 * personas en el mismo vuelo generan una sola tarjeta.
 *
 * @param {object[]} matches
 * @returns {object[]}
 */
export function groupFriendMatches(matches) {
  const groups = new Map();
  (matches || []).forEach((match) => {
    const locationType = match.locationType || "airport";
    const place =
      locationType === "airport"
        ? match.airportIata
        : locationType === "city"
          ? match.city
          : locationType === "flight"
            ? match.flightNumber
            : locationType === "dayoff"
              ? `day-${match.day}`
              : "unknown";
    const date = match.localDate || match.startedAt.slice(0, 10);
    const key = `${date}|${locationType}|${place || "unknown"}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        date,
        dateEnd: match.localDate || match.endedAt.slice(0, 10),
        airportIata: match.airportIata,
        airportCity: match.airportCity,
        city: match.city,
        flightNumber: match.flightNumber,
        route: match.route,
        locationType,
        confidence: match.confidence,
        airports: match.airports,
        day: match.day,
        labels: match.labels,
        matches: [],
      });
    }
    const group = groups.get(key);
    group.matches.push(match);
    // La confianza del grupo es la del mejor de sus tramos.
    if (match.confidence === CERTAIN_CONFIDENCE) group.confidence = CERTAIN_CONFIDENCE;
    else if (match.confidence === REAL_CONFIDENCE && group.confidence === WEAK_CONFIDENCE) {
      group.confidence = REAL_CONFIDENCE;
    }
  });
  return [...groups.values()].sort((left, right) => left.date.localeCompare(right.date));
}
