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
  // Un rato libre en común: ni el día entero (eso es `dayoff`) ni una escala.
  // Es el día 2 de diciembre: uno libra y el otro vuela a media tarde.
  freetime: "Rato libre",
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

/* Intersección de varias listas de tramos ordenados por inicio. */
function intersect(lists) {
  return lists.reduce((acc, list) => {
    const next = [];
    let i = 0;
    let j = 0;
    while (i < acc.length && j < list.length) {
      const startAt = Math.max(acc[i].startAt, list[j].startAt);
      const endAt = Math.min(acc[i].endAt, list[j].endAt);
      if (endAt > startAt) next.push({ startAt, endAt });
      if (acc[i].endAt < list[j].endAt) i += 1;
      else j += 1;
    }
    return next;
  });
}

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

      // La espera en el aeropuerto no dura hasta el siguiente despegue: al
      // aterrizar en casa uno se va a casa y vuelve para la firma. Antes duraba
      // desde la llegada del día 1 (22:45) hasta el despegue del día 2 (13:50),
      // quince horas en la terminal que tapaban incluso la firma de las 14:05
      // y convertían el rato libre en «hasta el despegue».
      const inicio = siguiente.firmaAt !== null ? siguiente.firmaAt : siguiente.departureAt;
      push("connection", destino, Math.max(flight.arrivalAt, inicio), siguiente.departureAt, {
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

  // ── Dónde está cuando no vuela ──
  //
  // La base no es solo un sitio donde se aterriza: es donde se está el resto
  // del tiempo. Sin esto, dos personas que no compartían aeropuerto salían con
  // ratos libres en común aunque una estuviera en Ibiza y la otra en Madrid.
  //
  // No es una presencia de aeropuerto (no se está en la terminal), así que
  // lleva su propio contexto y nunca genera una tarjeta de «escala».
  if (homeIata !== null) {
    // Los huecos entre llegadas y salidas son los ratos en casa. Se calculan
    // recortando lo que ya ocupa la agenda, para no solapar con los vuelos.
    const occupied = presences
      .map((presence) => ({ startAt: presence.startAt, endAt: presence.endAt }))
      .sort((left, right) => left.startAt - right.startAt);
    let cursor = periodStart;
    occupied.forEach((span) => {
      if (span.startAt > cursor) {
        push("home", homeIata, cursor, span.startAt, {
          event: null,
          eventKey: `home-${homeIata}-${cursor}`,
          flightNumber: "",
          context: "home",
        });
      }
      cursor = Math.max(cursor, span.endAt);
    });
    if (cursor < limiteDuro) {
      push("home", homeIata, cursor, limiteDuro, {
        event: null,
        eventKey: `home-${homeIata}-${cursor}`,
        flightNumber: "",
        context: "home",
      });
    }
  }

  return presences;
}

/**
 * Huecos libres de cada día del mes.
 *
 * Un día libre entero es solo el caso fácil. Lo que de verdad se comparte es
 * un rato: el día 2 de diciembre una persona libra entera y la otra vuela
 * MAD-LIS de 14:50 a 16:15, así que comparten la mañana y la tarde-noche. El
 * criterio anterior era todo-o-nada —basta un vuelo para tachar el día
 * entero— y por eso ese día no salía nada.
 *
 * Se devuelve, por día, la lista de huecos en los que la persona no trabaja.
 * Si el día está entero libre, un único hueco de 00:00 a 24:00.
 *
 * @returns {Map<number, Array<{ startAt: number, endAt: number }>>}
 */
function freeSlotsOf(user, year, month, timeZone) {
  const daysInMonth = new Date(year, month, 0).getDate();
  const busyByDay = new Map();

  (user.events || []).forEach((event) => {
    if (!isWorkEvent(event)) return;
    // Un día sin horas (un descanso mal marcado, un evento de solo `day`) no
    // dice cuándo ocupa: se trata como el día entero, que es lo conservador.
    if (!event.startsAt) {
      const day = Number(event.day);
      if (Number.isFinite(day)) {
        busyByDay.set(day, [{ startAt: -Infinity, endAt: Infinity }]);
      }
      return;
    }
    let cursor = new Date(event.startsAt).getTime();
    const end = event.endsAt ? new Date(event.endsAt).getTime() : cursor;
    // Un evento puntual (mismo inicio y fin) es como se guarda un día marcado a
    // mano del que solo se sabe que se trabajó. Ocupa el día entero: si se
    // tratara como un instante, el día salía como «libre» en la lista.
    if (end <= cursor) {
      const { year: y, month: m, day } = getDateInTimeZone(timeZone, cursor);
      if (y === year && m === month) {
        busyByDay.set(day, [{ startAt: -Infinity, endAt: Infinity }]);
      }
      return;
    }
    // Un evento que cruza la medianoche ocupa los dos días: se parte por día
    // del calendario en vez de asignarlo entero al de inicio.
    const lastMoment = end > cursor ? end : cursor + 1;
    while (cursor < lastMoment) {
      const { year: y, month: m, day: d } = getDateInTimeZone(timeZone, cursor);
      if (y === year && m === month) {
        const dayStart = new Date(
          zonedDateTimeToUtc({ year: y, month: m, day: d }, "00:00", timeZone),
        ).getTime();
        const dayEnd = new Date(
          zonedDateTimeToUtc(
            { year: y, month: m, day: d + 1 },
            "00:00",
            timeZone,
          ),
        ).getTime();
        const from = Math.max(cursor, dayStart);
        const to = Math.min(lastMoment, dayEnd);
        if (to > from) {
          if (!busyByDay.has(d)) busyByDay.set(d, []);
          busyByDay.get(d).push({ startAt: from, endAt: to });
        }
        cursor = dayEnd;
      } else {
        // Fuera del mes: se avanza al principio del siguiente día.
        const {
          year: y2,
          month: m2,
          day: d2,
        } = getDateInTimeZone(timeZone, cursor);
        cursor = new Date(
          zonedDateTimeToUtc(
            { year: y2, month: m2, day: d2 + 1 },
            "00:00",
            timeZone,
          ),
        ).getTime();
      }
    }
  });

  const slots = new Map();
  for (let day = 1; day <= daysInMonth; day += 1) {
    const dayStart = new Date(
      zonedDateTimeToUtc({ year, month, day }, "00:00", timeZone),
    ).getTime();
    const dayEnd = new Date(
      zonedDateTimeToUtc({ year, month, day: day + 1 }, "00:00", timeZone),
    ).getTime();
    const busy = (busyByDay.get(day) || [])
      .map((span) => ({
        startAt: Math.max(span.startAt, dayStart),
        endAt: Math.min(span.endAt, dayEnd),
      }))
      .filter((span) => span.endAt > span.startAt)
      .sort((left, right) => left.startAt - right.startAt);

    const free = [];
    let cursor = dayStart;
    busy.forEach((span) => {
      if (span.startAt > cursor)
        free.push({ startAt: cursor, endAt: span.startAt });
      cursor = Math.max(cursor, span.endAt);
    });
    if (cursor < dayEnd) free.push({ startAt: cursor, endAt: dayEnd });
    slots.set(day, free);
  }
  return slots;
}

/**
 * Días en los que una persona no trabaja **nada**: el caso de 24 h libres.
 *
 * Para saber si comparten un rato aunque uno vuele, se usan los huecos de
 * `freeSlotsOf`; esto se queda para la tarjeta de día libre completo, que es
 * la que no tiene horas que enseñar.
 *
 * @returns {Map<number, object[]>} día -> eventos de descanso de ese día
 */
function freeDaysOf(user, year, month, timeZone) {
  const slots = freeSlotsOf(user, year, month, timeZone);

  // Un día con un solo hueco que empieza a las 00:00 y acaba a las 24:00 está
  // entero libre.
  const libres = new Map();
  slots.forEach((gaps, day) => {
    const dayStart = new Date(
      zonedDateTimeToUtc({ year, month, day }, "00:00", timeZone),
    ).getTime();
    const dayEnd = new Date(
      zonedDateTimeToUtc({ year, month, day: day + 1 }, "00:00", timeZone),
    ).getTime();
    if (
      gaps.length === 1 &&
      gaps[0].startAt <= dayStart &&
      gaps[0].endAt >= dayEnd
    ) {
      libres.set(day, []);
    }
  });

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
    // Igual que en el rato libre: cada etiqueta tiene dueño.
    const labelsByUser = {};
    entry.users.forEach((user) => {
      const propias = (user.events || [])
        .filter((event) => !isWorkEvent(event) && Number(event.day) === day)
        .map((event) => String(event.label || "").trim())
        .filter(Boolean);
      if (propias.length) labelsByUser[user.id] = [...new Set(propias)];
    });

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
      // La etiqueta que puso el importador ("VA - VACACIONES", "X"), si la hay,
      // y de quién es cada una.
      labels,
      labelsByUser,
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

  // ── Ratos libres, **en el mismo sitio** ──
  //
  // Aquí estaba el fallo de fondo: se cruzaban los ratos libres de cada uno
  // sin mirar dónde estaba. El día 1 de diciembre Swiftair volaba MAD-PMI,
  // PMI-IBZ e IBZ-MAD, y el rato de 07:35 a 22:15 salía como «libre en común»
  // aunque lo pasaba en Ibiza. Estar libre no sirve de nada si el otro está a
  // mil kilómetros.
  //
  // Ahora cada persona está en un sitio concreto en cada instante (su base o
  // un aeropuerto de paso), y solo hay coincidencia cuando **los dos están en
  // el mismo sitio** y ninguno trabaja. Es lo mismo que ya se hacía con las
  // escalas, pero aplicado al tiempo libre.
  const MIN_FREE_TOGETHER_MINUTES = 120;
  const daysInMonth = new Date(year, month, 0).getDate();
  if (people.length >= 2) {
    const slotsByUser = new Map(
      people.map((person) => [
        person.user.id,
        freeSlotsOf(person.user, year, month, timeZone),
      ]),
    );

    // Cómo se llama el sitio donde está cada uno, por tramo. `home` es la base
    // (vive ahí); `arrival`/`connection`/`firma` es un aeropuerto de paso.
    const lugarDe = (presence) => {
      if (presence.context === "home") return { iata: presence.airportIata, enCasa: true };
      const iata = normalizeIata(presence.airportIata);
      const esBase = iata !== null && iata === normalizeIata(presence.user.base);
      return { iata, enCasa: esBase };
    };

    for (let day = 1; day <= daysInMonth; day += 1) {
      const dayStart = new Date(
        zonedDateTimeToUtc({ year, month, day }, "00:00", timeZone),
      ).getTime();
      const dayEnd = new Date(
        zonedDateTimeToUtc({ year, month, day: day + 1 }, "00:00", timeZone),
      ).getTime();

      // Por cada persona, los ratos libres de ese día partidos por el sitio en
      // que los pasa.
      const libresPorSitio = people.map((person) => {
        const huecos = (slotsByUser.get(person.user.id).get(day) || [])
          .map((gap) => ({
            startAt: Math.max(gap.startAt, dayStart),
            endAt: Math.min(gap.endAt, dayEnd),
          }))
          .filter((gap) => gap.endAt > gap.startAt);

        return huecos.flatMap((hueco) => {
          const trozos = [];
          let cursor = hueco.startAt;
          person.presences
            .filter((presence) => presence.endAt > hueco.startAt && presence.startAt < hueco.endAt)
            .sort((left, right) => left.startAt - right.startAt)
            .forEach((presence) => {
              const desde = Math.max(cursor, presence.startAt);
              const hasta = Math.min(hueco.endAt, presence.endAt);
              if (hasta > desde) {
                trozos.push({
                  startAt: desde,
                  endAt: hasta,
                  ...lugarDe(presence),
                  person,
                });
                cursor = Math.max(cursor, hasta);
              }
            });
          // Un rato sin presencia conocida no se puede situar: no cuenta.
          return trozos;
        });
      });

      // Agrupar por sitio y cruzar a todas las personas a la vez: si tres
      // coinciden en el mismo sitio es un hueco con tres personas.
      const sitios = new Map();
      libresPorSitio.forEach((trozos) =>
        trozos.forEach((trozo) => {
          if (!trozo.iata) return;
          if (!sitios.has(trozo.iata)) sitios.set(trozo.iata, new Map());
          const porPersona = sitios.get(trozo.iata);
          if (!porPersona.has(trozo.person.user.id)) {
            porPersona.set(trozo.person.user.id, []);
          }
          porPersona.get(trozo.person.user.id).push(trozo);
        }),
      );

      sitios.forEach((porPersona, iata) => {
        // Hace falta que estén todos: es una coincidencia de grupo.
        if (porPersona.size < people.length) return;
        const common = intersect(
          people.map((person) => porPersona.get(person.user.id) || []),
        );
        const relevantes = common.filter((gap) => {
          const minutos = Math.round((gap.endAt - gap.startAt) / 60000);
          if (minutos < MIN_FREE_TOGETHER_MINUTES) return false;
          // El día entero libre ya tiene su propia tarjeta (o es un día vacío
          // en el que no hace falta decir nada).
          if (gap.startAt <= dayStart && gap.endAt >= dayEnd) return false;
          // Si están los dos de paso en el mismo aeropuerto, eso ya lo cuenta
          // la tarjeta de escala. Repetirlo como «rato libre» es la misma
          // situación dos veces: el 29 en CDG salía en las dos listas.
          const yaEsEscala = people.every((person) =>
            person.presences.some(
              (presence) =>
                presence.airportIata === iata &&
                presence.context !== "home" &&
                presence.startAt <= gap.startAt &&
                presence.endAt >= gap.endAt,
            ),
          );
          return !yaEsEscala;
        });
        if (!relevantes.length) return;

        const descansos = people.flatMap(({ user }) =>
          (user.events || []).filter(
            (event) => !isWorkEvent(event) && Number(event.day) === day,
          ),
        );
        const labels = [
          ...new Set(
            descansos
              .map((event) => String(event.label || "").trim())
              .filter(Boolean),
          ),
        ];
        // La etiqueta es de una agenda concreta: «VA» es de quien tiene
        // vacaciones, no de los dos.
        const labelsByUser = {};
        people.forEach(({ user }) => {
          const propias = (user.events || [])
            .filter((event) => !isWorkEvent(event) && Number(event.day) === day)
            .map((event) => String(event.label || "").trim())
            .filter(Boolean);
          if (propias.length) labelsByUser[user.id] = [...new Set(propias)];
        });

        const enCasa = iata === normalizeIata(people[0].user.base)
          && people.every(({ user }) => iata === normalizeIata(user.base));

        matches.push({
          type: "shared_free_time",
          locationType: "freetime",
          confidence: REAL_CONFIDENCE,
          // Fecha local del día, no el ISO cortado: en Madrid el día 5 empieza
          // a las 23:00 UTC del 4.
          localDate: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
          // El sitio donde coinciden. Si es la base de los dos, se dice.
          airportIata: iata,
          airportCity: getAirportCity(iata) || iata,
          city: getAirportCity(iata) || iata,
          enCasa,
          day,
          labels,
          labelsByUser,
          // La ventana va del primer rato al último. La duración **no** se
          // suma: entre dos ratos puede haber un vuelo, y sumarlos decía «Dura
          // 22 h 35 min» cuando eran 14 h 50 y 7 h 45 separadas.
          startedAt: new Date(relevantes[0].startAt).toISOString(),
          endedAt: new Date(relevantes[relevantes.length - 1].endAt).toISOString(),
          distanceMinutes: relevantes.reduce(
            (longest, gap) =>
              Math.max(longest, Math.round((gap.endAt - gap.startAt) / 60000)),
            0,
          ),
          freeSlots: relevantes.map((gap) => ({
            startAt: new Date(gap.startAt).toISOString(),
            endAt: new Date(gap.endAt).toISOString(),
          })),
          participants: people.map(({ user }) => ({
            id: user.id,
            username: user.username,
            role: "free",
            event:
              (user.events || []).find(
                (event) => !isWorkEvent(event) && Number(event.day) === day,
              ) || null,
            at: new Date(relevantes[0].startAt).toISOString(),
            presenceStartedAt: new Date(relevantes[0].startAt).toISOString(),
            presenceEndedAt: new Date(relevantes[relevantes.length - 1].endAt).toISOString(),
            continuedIntoMatch: false,
            flightNumber: "",
            route: "",
            airportIata: iata,
          })),
          users: people.map(({ user }) => user),
          events: descansos,
        });
      });
    }
  }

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
      // Un día libre o un rato libre en común ya exigen a todas las personas
      // por construcción: el hueco se genera cruzando sus agendas, así que si
      // una no estuviera, no habría hueco. Pedirles además que «estén todos»
      // sobra, y con tres amistades seleccionadas hacía desaparecer los ratos
      // libres aunque se hubieran calculado con las tres.
      if (match.locationType === "dayoff" || match.locationType === "freetime") {
        return true;
      }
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
            : locationType === "dayoff" || locationType === "freetime"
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
        labelsByUser: match.labelsByUser ? { ...match.labelsByUser } : undefined,
        matches: [],
      });
    }
    const group = groups.get(key);
    group.matches.push(match);
    if (match.labelsByUser) {
      Object.entries(match.labelsByUser).forEach(([id, valores]) => {
        group.labelsByUser ||= {};
        group.labelsByUser[id] = [...new Set([...(group.labelsByUser[id] || []), ...valores])];
      });
    }
    // La confianza del grupo es la del mejor de sus tramos.
    if (match.confidence === CERTAIN_CONFIDENCE) group.confidence = CERTAIN_CONFIDENCE;
    else if (match.confidence === REAL_CONFIDENCE && group.confidence === WEAK_CONFIDENCE) {
      group.confidence = REAL_CONFIDENCE;
    }
  });
  return [...groups.values()].sort((left, right) => left.date.localeCompare(right.date));
}
