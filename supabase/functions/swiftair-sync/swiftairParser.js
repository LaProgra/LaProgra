// GENERADO — no editar a mano.
// Fuente: src/importers/swiftairParser.js
// Regenerar: npm run build:edge-parser

// Parser del ICS de Swiftair. Es la ÚNICA copia: el cliente lo importa y la
// Edge Function usa una versión TypeScript generada a partir de este fichero
// (`npm run build:edge-parser`). `npm test` falla si las dos se separan.
//
// Está en JavaScript con anotaciones JSDoc a propósito: TypeScript las valida
// igual que si fuera .ts, y así la misma fuente la puede consumir el cliente
// (Vite) sin paso de compilación.

/** @typedef {{ year: number, month: number, day: number }} DateParts */
/**
 * @typedef {{
 *   name: string,
 *   params: Record<string, string>,
 *   value: string,
 * }} IcsProperty
 */
/** @typedef {{ hours: number, minutes: number }} ClockTime */
/** @typedef {{ departure: ClockTime, arrival: ClockTime }} FlightInterval */
/** @typedef {"duty"|"rest"|"reserve"|"training"} ActivityType */
/**
 * @typedef {{
 *   label: string,
 *   desc: string,
 *   type: ActivityType,
 *   flightNumber: string,
 *   originIata: string,
 *   destinationIata: string,
 *   situated: boolean,
 * }} ClassifiedEvent
 */
/**
 * @typedef {{
 *   uid: string,
 *   day: number,
 *   month: number,
 *   year: number,
 *   startsAt: string|null,
 *   endsAt: string|null,
 *   firmaAt: string|null,
 *   legs: Array<{
 *     sequence: number,
 *     flightNumber: string,
 *     originIata: string,
 *     destinationIata: string,
 *     departureAt: string,
 *     arrivalAt: string,
 *   }>,
 *   label: string,
 *   desc: string,
 *   type: ActivityType,
 *   flightNumber: string,
 *   originIata: string,
 *   destinationIata: string,
 *   situated: boolean,
 * }} SwiftairEvent
 */
/**
 * @typedef {{
 *   swiftairCodesByIdent: Map<string, { slab: string, explanation: string }>,
 *   airlineIataByIcao: Map<string, string>,
 *   getAirportCity: (iata: string) => string,
 *   getDateInTimeZone: (timeZone: string, instant: string) => DateParts,
 *   zonedDateTimeToUtc: (date: DateParts, time: string, timeZone: string) => string|null,
 * }} ParserContext
 */

/**
 * Crea un parser ligado a los datos estáticos que necesita (códigos de
 * actividad, mapa ICAO -> IATA, ciudades y conversión de zonas horarias).
 * El cliente los importa de los CSV; la Edge Function los lee en Deno.
 *
 * @param {ParserContext} context
 */
export function createSwiftairParser(context) {
  const {
    swiftairCodesByIdent,
    airlineIataByIcao,
    getAirportCity,
    getDateInTimeZone,
    zonedDateTimeToUtc,
  } = context;

  const REST_CODES = new Set([
    "D",
    "DH",
    "DT",
    "L",
    "LCB",
    "LN",
    "LR",
    "LT",
    "LTR",
    "LX",
    "V",
    "VB",
    "VL",
    "VN",
    "VR",
    "X",
    "XX",
  ]);
  const RESERVE_CODES = new Set(["IM", "IMI", "N", "RE", "REI"]);
  const TRAINING_CODES = new Set([
    "CM",
    "CR",
    "FDM",
    "FI",
    "LPC",
    "MP",
    "OL",
    "OPC",
    "SE",
    "SI",
    "SM",
    "TR",
  ]);

  /** @param {string} text */
  function parseCsvRows(text) {
    return text
      .trim()
      .split(/\r?\n/)
      .map((line) => line.split(",").map((cell) => cell.trim()));
  }

  /** @param {string} text @returns {string[]} */
  function unfoldIcsLines(text) {
    return text
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .reduce((/** @type {string[]} */ lines, /** @type {string} */ line) => {
        if (/^[ \t]/.test(line) && lines.length) {
          lines[lines.length - 1] += line.slice(1);
        } else {
          lines.push(line);
        }
        return lines;
      }, /** @type {string[]} */ ([]));
  }

  /** @param {string} value @returns {string} */
  function unescapeIcsValue(value) {
    return value
      .replace(/\\n/gi, "\n")
      .replace(/\\,/g, ",")
      .replace(/\\;/g, ";")
      .replace(/\\\\/g, "\\");
  }

  /** @param {string} line @returns {IcsProperty|null} */
  function parseIcsProperty(line) {
    const separator = line.indexOf(":");
    if (separator === -1) return null;

    const [name, ...parameters] = line.slice(0, separator).split(";");
    const params = Object.fromEntries(
      parameters.map((parameter) => {
        const [key, value = ""] = parameter.split("=");
        return [key.toUpperCase(), value.replace(/^"|"$/g, "")];
      }),
    );

    return {
      name: name.toUpperCase(),
      params,
      value: unescapeIcsValue(line.slice(separator + 1)),
    };
  }

  /** @param {string} text @returns {Record<string, IcsProperty>[]} */
  function parseVEvents(text) {
    /** @type {Record<string, IcsProperty>[]} */
    const events = [];
    /** @type {Record<string, IcsProperty>|null} */
    let properties = null;

    unfoldIcsLines(text).forEach((line) => {
      if (line === "BEGIN:VEVENT") {
        properties = {};
        return;
      }
      if (line === "END:VEVENT") {
        if (properties) events.push(properties);
        properties = null;
        return;
      }
      if (!properties) return;

      const property = parseIcsProperty(line);
      if (
        property &&
        [
          "UID",
          "DTSTART",
          "DTEND",
          "SUMMARY",
          "DESCRIPTION",
          "LOCATION",
        ].includes(property.name)
      ) {
        properties[property.name] = property;
      }
    });

    return events;
  }

  /** @param {IcsProperty} [property] @returns {{date: DateParts, instant: string|null, isAllDay: boolean}|null} */
  function parseIcsDateTime(property) {
    if (!property?.value) return null;
    const match = property.value
      .trim()
      .match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?(Z)?$/);
    if (!match) return null;

    const date = {
      year: Number(match[1]),
      month: Number(match[2]),
      day: Number(match[3]),
    };
    const isAllDay = property.params.VALUE === "DATE" || !match[4];
    if (isAllDay) {
      return {
        date,
        instant: new Date(
          Date.UTC(date.year, date.month - 1, date.day),
        ).toISOString(),
        isAllDay: true,
      };
    }

    const time = `${match[4]}:${match[5]}:${match[6] || "00"}`;
    const instant = match[7]
      ? new Date(
          Date.UTC(
            date.year,
            date.month - 1,
            date.day,
            Number(match[4]),
            Number(match[5]),
            Number(match[6] || 0),
          ),
        ).toISOString()
      : zonedDateTimeToUtc(date, time, property.params.TZID || "UTC");

    return { date, instant, isAllDay: false };
  }

  /** @param {string} value @returns {string} */
  function normalizeToken(value) {
    return (
      (value || "")
        .trim()
        .split(/\s+/)[0]
        ?.toUpperCase()
        .replace(/\.+$/, "") || ""
    );
  }

  /** @param {string} code @returns {ActivityType} */
  function getActivityType(code) {
    if (REST_CODES.has(code)) return "rest";
    if (RESERVE_CODES.has(code)) return "reserve";
    if (TRAINING_CODES.has(code) || /^(CR|LPC|OL|OPC|SM)/.test(code)) {
      return "training";
    }
    return "duty";
  }

  /** @param {string} value @returns {string} */
  function normalizeFlightNumber(value) {
    const source = value.toUpperCase();
    if (/^\d+P?$/.test(source)) return `WT${source}`;

    const icaoMatch = source.match(/^([A-Z]{3})(\d.*)$/);
    if (!icaoMatch) return source;
    return `${airlineIataByIcao.get(icaoMatch[1]) || icaoMatch[1]}${icaoMatch[2]}`;
  }

  // El feed alterna "Reporting time" y "Debriefing time" según el tipo de jornada;
  // los dos son la hora del periodo (firma y cierre) y se escriben en UTC.
  /** @param {string} description @param {DateParts} date @returns {string|null} */
  function parseReportingTime(description, date) {
    const match = description.match(
      /(?:reporting|debriefing)\s+time\s*:\s*(\d{2})(\d{2})/i,
    );
    if (!match) return null;
    return new Date(
      Date.UTC(
        date.year,
        date.month - 1,
        date.day,
        Number(match[1]),
        Number(match[2]),
      ),
    ).toISOString();
  }

  /** @param {string} [location] @returns {FlightInterval|null} */
  function parseFlightLocationInterval(location) {
    const match = (location || "").match(/\((\d{2})(\d{2})Z-(\d{2})(\d{2})Z\)/);
    if (!match) return null;
    return {
      departure: { hours: Number(match[1]), minutes: Number(match[2]) },
      arrival: { hours: Number(match[3]), minutes: Number(match[4]) },
    };
  }

  // Anchors the (HHMMZ-HHMMZ) LOCATION interval to real UTC instants inside [periodStart, periodEnd].
  /** @param {FlightInterval} interval @param {string} periodStart @param {string} [periodEnd] @returns {{startsAt: string, endsAt: string}} */
  function resolveFlightTimesFromLocation(interval, periodStart, periodEnd) {
    const periodStartMs = new Date(periodStart).getTime();
    const periodEndMs = new Date(periodEnd || periodStart).getTime();
    const anchor = new Date(periodStartMs);
    const anchorYear = anchor.getUTCFullYear();
    const anchorMonth = anchor.getUTCMonth();
    const anchorDay = anchor.getUTCDate();

    /** @param {number} dayOffset @param {ClockTime} time */
    const buildCandidate = (dayOffset, time) =>
      Date.UTC(
        anchorYear,
        anchorMonth,
        anchorDay + dayOffset,
        time.hours,
        time.minutes,
      );

    const toleranceMs = 60_000;
    let departureMs = null;
    for (let offset = -1; offset <= 2; offset += 1) {
      const candidate = buildCandidate(offset, interval.departure);
      if (
        candidate >= periodStartMs - toleranceMs &&
        candidate <= periodEndMs + toleranceMs
      ) {
        departureMs = candidate;
        break;
      }
    }
    if (departureMs === null)
      departureMs = buildCandidate(0, interval.departure);

    const departureDate = new Date(departureMs);
    let arrivalMs = null;
    for (let offset = 0; offset <= 2; offset += 1) {
      const candidate = Date.UTC(
        departureDate.getUTCFullYear(),
        departureDate.getUTCMonth(),
        departureDate.getUTCDate() + offset,
        interval.arrival.hours,
        interval.arrival.minutes,
      );
      if (candidate >= departureMs) {
        arrivalMs = candidate;
        break;
      }
    }
    if (arrivalMs === null) arrivalMs = departureMs;

    return {
      startsAt: new Date(departureMs).toISOString(),
      endsAt: new Date(arrivalMs).toISOString(),
    };
  }

  /** @param {string} summary @returns {ClassifiedEvent} */
  function classifySwiftairEvent(summary) {
    const token = normalizeToken(summary);
    /**
     * @param {string} code
     * @param {{ slab: string, explanation: string }} activity
     * @param {string} [label]
     * @returns {ClassifiedEvent}
     */
    const asActivity = (code, activity, label = activity.slab) => ({
      label,
      desc: activity.explanation,
      type: getActivityType(code),
      flightNumber: "",
      originIata: "",
      destinationIata: "",
      situated: false,
    });
    const activity = swiftairCodesByIdent.get(token);
    if (activity) return asActivity(token, activity);

    const flightMatch = summary.match(/^\s*(\S+)\s+([A-Z]{3})-([A-Z]{3})\b/i);
    // Algunos eventos de reserva llevan un sufijo numérico en el identificador
    // (p. ej. "RE6 MAD-MAD"). El código base existe en el catálogo de
    // actividades, y la ruta MAD-MAD es el marcador de reserva del feed, no un
    // vuelo. Limitarlo a una ruta circular evita confundir vuelos reales cuyo
    // número coincida con un código de actividad (p. ej. RE6 MAD-BCN).
    const activitySuffix = token.match(/^([A-Z]+)\d+$/);
    const suffixActivity = activitySuffix
      ? swiftairCodesByIdent.get(activitySuffix[1])
      : null;
    if (
      suffixActivity &&
      activitySuffix &&
      getActivityType(activitySuffix[1]) === "reserve" &&
      flightMatch &&
      flightMatch[2].toUpperCase() === flightMatch[3].toUpperCase()
    ) {
      return asActivity(activitySuffix[1], suffixActivity, token);
    }
    if (flightMatch) {
      const flightNumber = normalizeFlightNumber(flightMatch[1]);
      if (!/[A-Z]/i.test(flightNumber) || !/\d/.test(flightNumber)) {
        return {
          label: token || "ACT",
          desc: "",
          type: "duty",
          flightNumber: "",
          originIata: "",
          destinationIata: "",
          situated: false,
        };
      }
      const origin = flightMatch[2].toUpperCase();
      const destination = flightMatch[3].toUpperCase();
      return {
        label: `${origin}-${destination}`,
        desc: `${getAirportCity(origin) || origin} - ${getAirportCity(destination) || destination}`,
        type: "duty",
        flightNumber,
        originIata: origin,
        destinationIata: destination,
        situated:
          !flightNumber.startsWith("WT") && !flightNumber.startsWith("QY"),
      };
    }

    return {
      label: token || "ACT",
      desc: "",
      type: "duty",
      flightNumber: "",
      originIata: "",
      destinationIata: "",
      situated: false,
    };
  }



  /** @param {string} text */
  function importSwiftairSchedule(text) {
    /** @type {Record<number, SwiftairEvent[]>} */
    const eventsByDay = {};
    /** @type {SwiftairEvent[]} */
    const todos = [];

    parseVEvents(text).forEach((properties) => {
      const start = parseIcsDateTime(properties.DTSTART);
      const end = parseIcsDateTime(properties.DTEND);
      if (!start?.instant) return;

      const summary = properties.SUMMARY?.value.trim() || "";
      const description = properties.DESCRIPTION?.value || "";
      // Swiftair usa el identificador N para una reserva de posicionamiento:
      // es un evento interno de la compañía, sin información útil ni accionable
      // para el usuario. Se omite antes de crear el evento y de calcular el
      // periodo, pero se conservan las demás reservas.
      if (normalizeToken(summary) === "N") return;
      const classified = classifySwiftairEvent(summary);

      let flightTimes = null;
      if (!start.isAllDay && classified.flightNumber) {
        const interval = parseFlightLocationInterval(properties.LOCATION?.value);
        if (interval) {
          flightTimes = resolveFlightTimesFromLocation(
            interval,
            start.instant,
            end?.instant || start.instant,
          );
        }
      }

      const startsAt = start.isAllDay
        ? null
        : flightTimes?.startsAt || start.instant;
      const endsAt = start.isAllDay
        ? null
        : flightTimes?.endsAt || end?.instant || null;
      // Cada VEVENT del feed es un vuelo suelto. Se publica también como una
      // "pierna" para que la comparación entre amigos use horas reales de salida
      // y llegada en vez de deducirlas del label.
      const legs =
        !start.isAllDay && classified.flightNumber && startsAt && endsAt
          ? [
              {
                sequence: 1,
                flightNumber: classified.flightNumber,
                originIata: classified.originIata,
                destinationIata: classified.destinationIata,
                departureAt: startsAt,
                arrivalAt: endsAt,
              },
            ]
          : [];

      const event = {
        uid: properties.UID?.value || "",
        day: start.date.day,
        month: start.date.month,
        year: start.date.year,
        startsAt,
        endsAt,
        firmaAt: start.isAllDay
          ? null
          : parseReportingTime(
              description,
              getDateInTimeZone("UTC", start.instant),
            ),
        legs,
        ...classified,
      };

      if (!eventsByDay[event.day]) eventsByDay[event.day] = [];
      eventsByDay[event.day].push(event);
      todos.push(event);
    });

    // El periodo es el del evento más antiguo (comportamiento de siempre).
    const primero = todos.reduce(
      (/** @type {SwiftairEvent|null} */ min, /** @type {SwiftairEvent} */ event) =>
        !min ||
        Date.UTC(event.year, event.month - 1, event.day) <
          Date.UTC(min.year, min.month - 1, min.day)
          ? event
          : min,
      null,
    );

    return {
      events: eventsByDay,
      period: primero ? { month: primero.month, year: primero.year } : null,
    };
  }

  return { importSwiftairSchedule };
}