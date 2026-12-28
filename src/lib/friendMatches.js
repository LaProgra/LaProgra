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
  simulator: "Mismo simulador",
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

const normalizeEventText = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleUpperCase("es")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

function isSimulatorEvent(event) {
  return event?.type === "simulator" ||
    /\b(?:SIM|SIMULADOR|SIMULATOR)\b/i.test(
      `${event?.label || ""} ${event?.desc || event?.description || ""}`,
    );
}

function simulatorIdentity(event) {
  // No se compara `event.id`: en los calendarios sincronizados suele ser la
  // PK local de la fila, distinta para cada persona. Sí se priorizan IDs de
  // actividad explícitos y se valida también la descripción del evento.
  const sharedId = event?.activityId || event?.eventId || event?.simulatorId || event?.uid;
  const identifier = sharedId
    ? `id:${normalizeEventText(sharedId)}`
    : `label:${normalizeEventText(event?.label)}`;
  const description = normalizeEventText(event?.desc || event?.description);
  if (identifier === "label:" && !description) return "";
  return `${identifier}|description:${description}`;
}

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

function eventInCalendarMonth(event, year, month) {
  const eventYear = event?.year;
  const eventMonth = event?.month;
  const hasYear = eventYear !== undefined && eventYear !== null && eventYear !== "";
  const hasMonth = eventMonth !== undefined && eventMonth !== null && eventMonth !== "";
  if (hasYear && Number(eventYear) !== year) return false;
  if (hasMonth && Number(eventMonth) !== month) return false;
  return true;
}

function dayOffLabel(event) {
  const label = String(event?.label || "").trim();
  // A timed, one-letter code (such as Iberia's F - FRANCO SERVICIO) can be
  // classified as a rest code and make the whole day free. Once it contributes
  // to a full-day match, the shorthand adds no useful description.
  const isTimedRestCode =
    event?.type === "rest" &&
    event.startsAt &&
    event.endsAt &&
    /^[A-Z]$/i.test(label);
  return isTimedRestCode ? "" : label;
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
      if (!eventInCalendarMonth(event, year, month)) return;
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
/**
 * Los ratos libres del mes **sin cortar por día**.
 *
 * `freeSlotsOf` parte los huecos a las 00:00 porque el calendario se lee por
 * días, y para pintar el mes está bien. Pero una noche no se acaba a medianoche
 * y vuelve a empezar: el 24 de diciembre Swiftair vuelve a casa a las 15:00 y
 * no vuelve a volar hasta el 26, así que ese rato va del 24 por la tarde al 26
 * por la mañana. Partirlo por día hacía que la lista enseñara dos tarjetas
 * seguidas del mismo rato.
 *
 * Aquí los huecos son continuos; el corte por día se hace después, solo para
 * explicar el rato, no para cortarlo.
 */
function freeSpansOf(user, year, month, timeZone) {
  const monthStart = new Date(
    zonedDateTimeToUtc({ year, month, day: 1 }, "00:00", timeZone),
  ).getTime();
  const nextMonth = new Date(Date.UTC(year, month, 1));
  const monthEnd = new Date(
    zonedDateTimeToUtc(
      { year: nextMonth.getUTCFullYear(), month: nextMonth.getUTCMonth() + 1, day: 1 },
      "00:00",
      timeZone,
    ),
  ).getTime();

  // Lo que ocupa la agenda, recortado al mes y sin bordes de día.
  const ocupado = [];
  (user.events || []).forEach((event) => {
    if (!isWorkEvent(event)) return;
    if (!event.startsAt) {
      if (!eventInCalendarMonth(event, year, month)) return;
      const day = Number(event.day);
      if (!Number.isFinite(day)) return;
      ocupado.push({
        startAt: new Date(
          zonedDateTimeToUtc({ year, month, day }, "00:00", timeZone),
        ).getTime(),
        endAt: new Date(
          zonedDateTimeToUtc({ year, month, day: day + 1 }, "00:00", timeZone),
        ).getTime(),
      });
      return;
    }
    const startAt = new Date(event.startsAt).getTime();
    const endAt = event.endsAt ? new Date(event.endsAt).getTime() : startAt;
    if (endAt > startAt) {
      ocupado.push({ startAt, endAt });
      return;
    }
    // Un evento puntual es un día marcado a mano: ocupa el día entero.
    const { year: y, month: m, day } = getDateInTimeZone(timeZone, startAt);
    if (y === year && m === month) {
      ocupado.push({
        startAt: new Date(
          zonedDateTimeToUtc({ year, month, day }, "00:00", timeZone),
        ).getTime(),
        endAt: new Date(
          zonedDateTimeToUtc({ year, month, day: day + 1 }, "00:00", timeZone),
        ).getTime(),
      });
    }
  });

  ocupado.sort((left, right) => left.startAt - right.startAt);

  const libres = [];
  let cursor = monthStart;
  ocupado.forEach((span) => {
    const startAt = Math.max(span.startAt, monthStart);
    const endAt = Math.min(span.endAt, monthEnd);
    if (endAt <= startAt) return;
    if (startAt > cursor) libres.push({ startAt: cursor, endAt: startAt });
    cursor = Math.max(cursor, endAt);
  });
  if (cursor < monthEnd) libres.push({ startAt: cursor, endAt: monthEnd });
  return libres;
}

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
    if (isWorkEvent(event) || !eventInCalendarMonth(event, year, month)) return;
    // Los eventos de descanso del importador no traen hora: solo `day`. Sin
    // este caso acabarían todos en el día 1.
    const date = event.startsAt
      ? getDateInTimeZone(timeZone, event.startsAt)
      : null;
    if (date && (date.year !== year || date.month !== month)) return;
    const day = date?.day ?? Number(event.day);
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
 * @param {"all"|"any"} [options.mode] solo cambia el umbral de participación:
 *   las coincidencias parciales se devuelven en ambos modos
 * @param {number} options.month
 * @param {number} options.year
 * @param {string} [options.baseIata] base de la persona (no se usa para inventar presencia)
 * @param {string} [options.timeZone]
 * @param {Set<string>|string[]} [options.restCodes] etiquetas propias que el usuario ha marcado como descanso
 * @returns {object[]} coincidencias, ordenadas por fecha
 */
export function compareFriendSchedules(currentEvents, friendUsers, options = {}) {
  const { month, year } = options;
  const timeZone = options.timeZone || "Europe/Madrid";
  const restCodes = new Set(
    Array.from(options.restCodes || []).map((label) =>
      String(label || "").trim().toLocaleUpperCase("es"),
    ),
  );
  const ownEvents = (currentEvents || []).map((event) =>
    restCodes.has(String(event.label || "").trim().toLocaleUpperCase("es"))
      ? { ...event, type: "rest" }
      : event,
  );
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
    { id: "me", username: "Tú", base: options.baseIata, events: ownEvents },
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
    const labels = [...new Set(entry.events.map(dayOffLabel).filter(Boolean))];
    // Igual que en el rato libre: cada etiqueta tiene dueño.
    const labelsByUser = {};
    entry.users.forEach((user) => {
      const propias = (user.events || [])
        .filter(
          (event) =>
            eventInCalendarMonth(event, year, month) &&
            !isWorkEvent(event) &&
            Number(event.day) === day,
        )
        .map(dayOffLabel)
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
    // Cómo se llama el sitio donde está cada uno, por tramo. `home` es la base
    // (vive ahí); `arrival`/`connection`/`firma` es un aeropuerto de paso.
    const lugarDe = (presence) => {
      if (presence.context === "home") return { iata: presence.airportIata, enCasa: true };
      const iata = normalizeIata(presence.airportIata);
      const esBase = iata !== null && iata === normalizeIata(presence.user.base);
      return { iata, enCasa: esBase };
    };

    // ── Ratos libres en común, en ventanas continuas ──
    //
    // Un rato libre no es de un día: empieza cuando uno acaba de volar y
    // termina cuando al otro le toca firmar. El 1 de diciembre Swiftair
    // aterriza a las 23:45 y no firma hasta las 14:05 del día 2, así que el
    // rato va de un día al otro. Antes se partía por la medianoche y salían
    // dos tarjetas («00:00–02:50» y «00:00–14:50») que son el mismo rato
    // cortado en seco.
    //
    // Se calcula la intersección de las agendas sin recortar por día y luego
    // se parte **solo donde alguien trabaja**, que es lo único que interrumpe
    // de verdad. La ventana se fecha por el día en que empieza y guarda el
    // desglose por día para poder explicarla.
    const porPersona = new Map(
      people.map((person) => [person.user.id, []]),
    );
    people.forEach((person) => {
      // Los huecos del mes entero, ya sin bordes de día.
      let huecos = freeSpansOf(person.user, year, month, timeZone);

      huecos.forEach((hueco) => {
        let cursor = hueco.startAt;
        const presencias = person.presences
          .filter(
            (presence) =>
              presence.endAt > hueco.startAt && presence.startAt < hueco.endAt,
          )
          .sort((left, right) => left.startAt - right.startAt);
        const lista = porPersona.get(person.user.id);
        presencias.forEach((presence) => {
          const desde = Math.max(cursor, presence.startAt);
          const hasta = Math.min(hueco.endAt, presence.endAt);
          if (hasta > desde) {
            lista.push({ startAt: desde, endAt: hasta, ...lugarDe(presence) });
            cursor = Math.max(cursor, hasta);
          }
        });
        // Lo que se enseña es el mes mirado: un rato que viene de antes se
        // recorta al día 1, no se arrastra desde noviembre.
        const inicioMes = new Date(
          zonedDateTimeToUtc({ year, month, day: 1 }, "00:00", timeZone),
        ).getTime();
        lista.forEach((tramo) => {
          if (tramo.startAt < inicioMes) tramo.startAt = inicioMes;
        });
        // Un rato sin presencia conocida no se puede situar: no cuenta.
      });
    });

    // Por sitio: el cruce exige a todas las personas, y el rato se parte donde
    // alguna deja de estar libre en ese sitio (su vuelo, su traslado).
    const sitios = new Map();
    porPersona.forEach((trozos, userId) => {
      trozos.forEach((trozo) => {
        if (!trozo.iata) return;
        if (!sitios.has(trozo.iata)) sitios.set(trozo.iata, new Map());
        const porUsuario = sitios.get(trozo.iata);
        if (!porUsuario.has(userId)) porUsuario.set(userId, []);
        porUsuario.get(userId).push(trozo);
      });
    });

    sitios.forEach((porUsuario, iata) => {
      if (porUsuario.size < people.length) return;
      const common = intersect(
        people.map((person) => porUsuario.get(person.user.id) || []),
      );

      // El tramo entero del mes libre ya tiene su propia tarjeta (o es un mes
      // vacío en el que no hace falta decir nada).
      const firstDay = new Date(
        zonedDateTimeToUtc({ year, month, day: 1 }, "00:00", timeZone),
      ).getTime();
      const lastDay = new Date(
        zonedDateTimeToUtc(
          { year, month, day: daysInMonth + 1 },
          "00:00",
          timeZone,
        ),
      ).getTime();

      // Un día entero libre es otra tarjeta («día libre»), no un rato. Se
      // descarta aquí, ya sin bordes de día: si no, un mes en el que nadie
      // trabaja sacaba veintitrés tarjetas de 24 h.
      const dias = common.filter((gap) => {
        // El umbral se aplica a cada día aprovechable, no al bloque entero: si
        // no, una noche que cruza la medianoche se cortaba en dos y cada mitad
        // tenía que pasar los 120 minutos por su cuenta.
        if (gap.startAt <= firstDay && gap.endAt >= lastDay) return false;
        const desde = getDateInTimeZone(timeZone, gap.startAt);
        const hasta = getDateInTimeZone(timeZone, gap.endAt - 1);
        // De las 00:00 del día a las 24:00 del mismo día es un día libre.
        const inicioDelDia = new Date(
          zonedDateTimeToUtc(desde, "00:00", timeZone),
        ).getTime();
        const finDelDia = new Date(
          zonedDateTimeToUtc(
            { ...hasta, day: hasta.day + 1 },
            "00:00",
            timeZone,
          ),
        ).getTime();
        // Un bloque que empieza justo a las 00:00 acaba a las 24:00 del día
        // anterior, no de éste: mirar `hasta` para arriba lo descartaba como
        // «día entero» y partía la noche en dos.
        // Se descarta solo si el bloque **empieza y acaba** en los bordes de un
        // día: de las 00:00 a las 24:00 de uno o varios días seguidos es uno
        // o varios días libres, que ya tienen su tarjeta.
        const diasSeguidos =
          desde.day === hasta.day &&
          desde.month === hasta.month &&
          desde.year === hasta.year;
        if (!diasSeguidos) return true;
        const finDeEseDia = new Date(
          zonedDateTimeToUtc(
            { ...desde, day: desde.day + 1 },
            "00:00",
            timeZone,
          ),
        ).getTime();
        return !(gap.startAt <= inicioDelDia && gap.endAt >= finDeEseDia);
      });

      // Nada puede empezar antes del mes mirado: la presencia de casa cubre
      // desde antes del día 1 y la ventana se arrastraba a noviembre.
      const inicioDelMes = new Date(
        zonedDateTimeToUtc({ year, month, day: 1 }, "00:00", timeZone),
      ).getTime();
      dias.forEach((bloque) => {
        const gap = {
          startAt: Math.max(bloque.startAt, inicioDelMes),
          endAt: bloque.endAt,
        };
        if (gap.endAt <= gap.startAt) return;
        // Si están los dos de paso en el mismo aeropuerto, eso ya lo cuenta la
        // tarjeta de escala. Repetirlo como «rato libre» es la misma situación
        // dos veces: el 29 en CDG salía en las dos listas.
        const yaEsEscala = people.every((person) =>
          person.presences.some(
            (presence) =>
              presence.airportIata === iata &&
              presence.context !== "home" &&
              presence.startAt <= gap.startAt &&
              presence.endAt >= gap.endAt,
          ),
        );
        if (yaEsEscala) return;

        // Días que toca la ventana, de principio a fin aunque caiga en dos
        // meses distintos: una ventana que empieza el 31 de diciembre no debe
        // perder su parte de enero.
        const dayOf = (instant) => {
          const { year: y, month: m, day } = getDateInTimeZone(timeZone, instant);
          if (y === year && m === month) return day;
          // Fuera del mes mirado: se guarda el día relativo al día 1, que es
          // lo único que hace falta para ordenar y para numerar la noche.
          const base = new Date(
            zonedDateTimeToUtc({ year, month, day: 1 }, "00:00", timeZone),
          ).getTime();
          const own = new Date(
            zonedDateTimeToUtc({ year: y, month: m, day }, "00:00", timeZone),
          ).getTime();
          return 1 + Math.round((own - base) / 86400000);
        };

        const nextDayStart = (day) =>
          new Date(
            zonedDateTimeToUtc({ year, month, day: day + 1 }, "00:00", timeZone),
          ).getTime();

        const inicioDia = dayOf(gap.startAt);
        const finDia = dayOf(gap.endAt - 1);

        // Desglose por día: es lo que deja leer la tarjeta en clave diaria sin
        // volver a partir el rato.
        const days = [];
        for (let day = inicioDia; day <= finDia; day += 1) {
          const dayStart = new Date(
            zonedDateTimeToUtc({ year, month, day }, "00:00", timeZone),
          ).getTime();
          const dayEnd = nextDayStart(day);
          const from = Math.max(gap.startAt, dayStart);
          const to = Math.min(gap.endAt, dayEnd);
          if (to > from) {
            days.push({
              day,
              startAt: new Date(from).toISOString(),
              endAt: new Date(to).toISOString(),
            });
          }
        }

        // Solo el trozo que cae en el mes que se está mirando.
        const visible = days.filter(
          (part) => part.day >= 1 && part.day <= daysInMonth,
        );
        if (!visible.length) return;
        // Cada día tiene que dar al menos el umbral; una ventana que solo deja
        // minutos sueltos en dos días no es un rato que se pueda aprovechar.
        const aprovechables = visible.filter(
          (part) =>
            Math.round((Date.parse(part.endAt) - Date.parse(part.startAt)) / 60000) >=
            MIN_FREE_TOGETHER_MINUTES,
        );
        if (!aprovechables.length) return;

        const descansos = people.flatMap(({ user }) =>
          (user.events || []).filter(
            (event) =>
              eventInCalendarMonth(event, year, month) &&
              !isWorkEvent(event) && Number(event.day) === visible[0].day,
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
            .filter(
              (event) =>
                eventInCalendarMonth(event, year, month) &&
                !isWorkEvent(event) && Number(event.day) === visible[0].day,
            )
            .map((event) => String(event.label || "").trim())
            .filter(Boolean);
          if (propias.length) labelsByUser[user.id] = [...new Set(propias)];
        });

        const enCasa =
          iata === normalizeIata(people[0].user.base) &&
          people.every(({ user }) => iata === normalizeIata(user.base));

        const isoDate = (day) =>
          `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

        matches.push({
          type: "shared_free_time",
          locationType: "freetime",
          confidence: REAL_CONFIDENCE,
          // Día en que empieza la ventana. Sin desglose, una ventana que cruza
          // la medianoche no se podría ordenar ni situar.
          localDate: isoDate(visible[0].day),
          localDateEnd: isoDate(visible[visible.length - 1].day),
          // El sitio donde coinciden. Si es la base de los dos, se dice.
          airportIata: iata,
          airportCity: getAirportCity(iata) || iata,
          city: getAirportCity(iata) || iata,
          enCasa,
          day: visible[0].day,
          labels,
          labelsByUser,
          startedAt: new Date(gap.startAt).toISOString(),
          endedAt: new Date(gap.endAt).toISOString(),
          // El rato ya no se parte por día, así que la ventana y el hueco son
          // lo mismo: la duración es la del rato entero.
          distanceMinutes: Math.round(
            (gap.endAt - gap.startAt) / 60000,
          ),
          freeSlots: [
            {
              startAt: new Date(gap.startAt).toISOString(),
              endAt: new Date(gap.endAt).toISOString(),
            },
          ],
          // El mismo rato, mirado día a día. Es lo que permite leer «esto
          // empieza el 1 por la noche y acaba el 2 a mediodía».
          freeDays: days.map((part) => ({
            day: part.day,
            localDate: isoDate(part.day),
            startAt: part.startAt,
            endAt: part.endAt,
          })),
          participants: people.map(({ user }) => ({
            id: user.id,
            username: user.username,
            role: "free",
            event:
              (user.events || []).find(
                (event) =>
                  eventInCalendarMonth(event, year, month) &&
                  !isWorkEvent(event) && Number(event.day) === visible[0].day,
              ) || null,
            at: new Date(gap.startAt).toISOString(),
            presenceStartedAt: new Date(gap.startAt).toISOString(),
            presenceEndedAt: new Date(gap.endAt).toISOString(),
            continuedIntoMatch: false,
            flightNumber: "",
            route: "",
            airportIata: iata,
          })),
          users: people.map(({ user }) => user),
          events: descansos,
        });
      });
    });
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
    // Una coincidencia de vuelo solo se muestra si participa todo el grupo
    // seleccionado. Si una de tres personas está en tierra, no comparten ese
    // vuelo aunque las otras dos sí.
    if (group.members.size < people.length) return;
    const members = people.map(({ user }) => group.members.get(user.id));
    if (members.some((member) => !member)) return;
    const route =
      group.origin && group.destination ? `${group.origin}-${group.destination}` : "";
    const addFlightMatch = (members) => {
      const startAt = Math.max(...members.map(({ segment }) => segment.departureAt));
      const endAt = Math.min(...members.map(({ segment }) => segment.arrivalAt));
      if (endAt <= startAt) return false;
      matches.push({
        type: "same_flight",
        locationType: "flight",
        confidence: CERTAIN_CONFIDENCE,
        airportIata: null,
        airportCity: null,
        city: null,
        flightNumber: group.number,
        route,
        localDate: (() => {
          const date = getDateInTimeZone(timeZone, startAt);
          return `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
        })(),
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
      return true;
    };

    addFlightMatch(members);
  });

  // Si todas las personas seleccionadas comparten una secuencia consecutiva
  // de vuelos, también comparten el tiempo entre esos tramos. Se extiende la
  // coincidencia solo cuando participa el grupo completo; una pareja no debe
  // pintar de violeta el tiempo de la tercera persona, que está en tierra.
  const vuelosDe = (user) =>
    (user.events || [])
      .flatMap((event) =>
        flightSegments(event).map((segment) => ({ segment, event })),
      )
      .filter(({ segment }) => {
        const number = normalizeFlightNumber(segment.flightNumber);
        return (
          number &&
          Number.isFinite(segment.departureAt) &&
          Number.isFinite(segment.arrivalAt) &&
          segment.arrivalAt > segment.departureAt &&
          segment.arrivalAt > periodStart &&
          segment.departureAt < periodEnd
        );
      })
      .sort((left, right) => left.segment.departureAt - right.segment.departureAt);

  const addSharedFlightLines = (selectedPeople) => {
    if (selectedPeople.length < 2) return;
    const flights = selectedPeople.map(({ user }) => vuelosDe(user));
    let leftIndex = 0;
    let rightIndex = 0;
    let line = [];

    const publishLine = () => {
      if (line.length < 2) {
        line = [];
        return;
      }

      // Alinea las mismas piernas, en el mismo orden, para todos los usuarios
      // seleccionados. Si uno no comparte una de ellas, el hueco de la línea
      // tampoco cuenta como coincidencia del grupo entero.
      const aligned = line.map((entry) => [entry.left, entry.right]);
      let complete = true;
      for (let personIndex = 2; personIndex < selectedPeople.length; personIndex += 1) {
        let searchFrom = 0;
        let previous = null;
        line.forEach((entry, legIndex) => {
          if (!complete) return;
          const target = entry.left.segment;
          let foundIndex = -1;
          for (let index = searchFrom; index < flights[personIndex].length; index += 1) {
            const candidate = flights[personIndex][index];
            const segment = candidate.segment;
            const sameLeg =
              normalizeFlightNumber(segment.flightNumber) === normalizeFlightNumber(target.flightNumber) &&
              normalizeIata(segment.originIata) === normalizeIata(target.originIata) &&
              normalizeIata(segment.destinationIata) === normalizeIata(target.destinationIata) &&
              Math.min(segment.arrivalAt, target.arrivalAt) > Math.max(segment.departureAt, target.departureAt);
            const followsPrevious =
              !previous ||
              (index === searchFrom &&
                normalizeIata(previous.segment.destinationIata) === normalizeIata(segment.originIata));
            if (sameLeg && followsPrevious) {
              foundIndex = index;
              break;
            }
          }
          if (foundIndex < 0) {
            complete = false;
            return;
          }
          const candidate = flights[personIndex][foundIndex];
          aligned[legIndex].push(candidate);
          searchFrom = foundIndex + 1;
          previous = candidate;
        });
      }
      if (!complete) {
        line = [];
        return;
      }

      // Requiere un solape temporal en cada pierna entre todas las personas.
      const allLegsOverlap = aligned.every((members) =>
        Math.min(...members.map(({ segment }) => segment.arrivalAt)) >
        Math.max(...members.map(({ segment }) => segment.departureAt)),
      );
      if (!allLegsOverlap) {
        line = [];
        return;
      }

      const first = aligned[0];
      const last = aligned[aligned.length - 1];
      let startAt = Math.max(...first.map(({ segment }) => segment.departureAt));
      const signatures = first
        .map(({ event }) => event.firmaAt)
        .filter(Boolean)
        .map((value) => new Date(value).getTime());
      if (
        signatures.length === selectedPeople.length &&
        signatures.every((signature) => Number.isFinite(signature) && signature <= startAt)
      ) {
        startAt = Math.max(...signatures);
      }
      const endAt = Math.min(...last.map(({ segment }) => segment.arrivalAt));
      const visibleStart = Math.max(startAt, periodStart);
      const visibleEnd = Math.min(endAt, periodEnd);
      if (visibleEnd > visibleStart) {
        const firstSegment = first[0].segment;
        const number = normalizeFlightNumber(firstSegment.flightNumber);
        const origin = normalizeIata(firstSegment.originIata) || "";
        const destination = normalizeIata(firstSegment.destinationIata) || "";
        const route = origin && destination ? `${origin}-${destination}` : "";
        const local = getDateInTimeZone(timeZone, visibleStart);
        const localDate = `${local.year}-${String(local.month).padStart(2, "0")}-${String(local.day).padStart(2, "0")}`;
        matches.push({
          type: "same_flight_line",
          locationType: "flight",
          confidence: CERTAIN_CONFIDENCE,
          flightNumber: number,
          route,
          localDate,
          startedAt: new Date(visibleStart).toISOString(),
          endedAt: new Date(visibleEnd).toISOString(),
          distanceMinutes: Math.round((endAt - startAt) / 60000),
          participants: selectedPeople.map(({ user }, index) => {
            const firstFlight = first[index];
            const lastFlight = last[index];
            return {
              id: user.id,
              username: user.username,
              role: "flight",
              event: firstFlight.event,
              at: new Date(visibleStart).toISOString(),
              presenceStartedAt: new Date(firstFlight.segment.departureAt).toISOString(),
              presenceEndedAt: new Date(lastFlight.segment.arrivalAt).toISOString(),
              continuedIntoMatch: false,
              flightNumber: number,
              route,
            };
          }),
          users: selectedPeople.map(({ user }) => user),
          events: first.map(({ event }) => event),
        });
      }
      line = [];
    };

    while (leftIndex < flights[0].length && rightIndex < flights[1].length) {
      const leftFlight = flights[0][leftIndex];
      const rightFlight = flights[1][rightIndex];
      const a = leftFlight.segment;
      const b = rightFlight.segment;
      const sameLeg =
        normalizeFlightNumber(a.flightNumber) === normalizeFlightNumber(b.flightNumber) &&
        normalizeIata(a.originIata) === normalizeIata(b.originIata) &&
        normalizeIata(a.destinationIata) === normalizeIata(b.destinationIata) &&
        Math.min(a.arrivalAt, b.arrivalAt) > Math.max(a.departureAt, b.departureAt);
      if (sameLeg) {
        const previous = line.at(-1);
        const consecutive =
          !previous ||
          (previous.leftIndex + 1 === leftIndex &&
            previous.rightIndex + 1 === rightIndex &&
            normalizeIata(previous.left.segment.destinationIata) === normalizeIata(a.originIata) &&
            normalizeIata(previous.right.segment.destinationIata) === normalizeIata(b.originIata));
        if (!consecutive) publishLine();
        line.push({ left: leftFlight, right: rightFlight, leftIndex, rightIndex });
        leftIndex += 1;
        rightIndex += 1;
      } else {
        publishLine();
        if (a.departureAt <= b.departureAt) leftIndex += 1;
        else rightIndex += 1;
      }
    }
    publishLine();
  };

  addSharedFlightLines(people);

  // ── Mismo simulador: mismo identificador o descripción y mismo horario ──
  const simulatorGroups = new Map();
  people.forEach(({ user }) => {
    (user.events || []).forEach((event) => {
      if (!isSimulatorEvent(event) || !event.startsAt || !event.endsAt) return;
      const startAt = new Date(event.startsAt).getTime();
      const endAt = new Date(event.endsAt).getTime();
      if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt) return;
      if (endAt <= periodStart || startAt >= periodEnd) return;
      const identity = simulatorIdentity(event);
      if (!identity) return;
      const key = `${identity}|${startAt}|${endAt}`;
      if (!simulatorGroups.has(key)) {
        simulatorGroups.set(key, { identity, startAt, endAt, members: new Map() });
      }
      simulatorGroups.get(key).members.set(user.id, { user, event });
    });
  });

  simulatorGroups.forEach((group) => {
    if (group.members.size < 2) return;
    const members = [...group.members.values()];
    const visibleStart = Math.max(group.startAt, periodStart);
    const visibleEnd = Math.min(group.endAt, periodEnd);
    if (visibleEnd <= visibleStart) return;
    const simulatorLabel =
      members[0].event.label || members[0].event.desc || members[0].event.description || "Simulador";
    matches.push({
      type: "same_simulator",
      locationType: "simulator",
      confidence: CERTAIN_CONFIDENCE,
      simulatorLabel,
      localDate: (() => {
        const date = getDateInTimeZone(timeZone, visibleStart);
        return `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
      })(),
      startedAt: new Date(visibleStart).toISOString(),
      endedAt: new Date(visibleEnd).toISOString(),
      distanceMinutes: Math.round((group.endAt - group.startAt) / 60000),
      participants: members.map(({ user, event }) => ({
        id: user.id,
        username: user.username,
        role: "simulator",
        event,
        at: new Date(visibleStart).toISOString(),
        presenceStartedAt: new Date(group.startAt).toISOString(),
        presenceEndedAt: new Date(group.endAt).toISOString(),
        continuedIntoMatch: false,
      })),
      users: members.map(({ user }) => user),
      events: members.map(({ event }) => event),
    });
  });

  const all = [...seen.values(), ...matches];

  /* `mode` ya no descarta coincidencias: dice cuánta gente hace falta para
   * llamarlo coincidencia.
   *
   * Antes, «todos» tiraba todo aquello en lo que no estuviera el grupo entero.
   * Con dos amistades seleccionadas eso es razonable, pero con tres o cuatro
   * es una máquina de borrar: basta con que alguien no coincida para que
   * desaparezca lo que sí comparten los demás. Además obliga a elegir entre
   * «coincidir todos» y «coincidir alguno», cuando lo útil es ver las dos
   * cosas a la vez y saber cuántos son.
   *
   * Así que no se filtra nada: cada coincidencia viaja con su gente y el
   * calendario pinta la intensidad según cuántos sean. `mode: "all"` sigue
   * aceptándose por compatibilidad, pero ya no borra nada.
   */
  return [...all].sort(
    (left, right) => new Date(left.startedAt) - new Date(right.startedAt),
  );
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
            ? `${match.flightNumber || ""}-${match.route || ""}`
            : locationType === "simulator"
              ? match.simulatorLabel || match.activityLabel || "simulator"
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
        simulatorLabel: match.simulatorLabel || match.activityLabel,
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
