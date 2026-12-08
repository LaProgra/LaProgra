import { getAirportTimeZone } from "./airports";
import {
  formatEventTime,
  getEventDisplayDate,
  normalizeTimeZone,
} from "./timeZone";

// Cómo se muestran las horas según el uso horario elegido.
//
// Hay cuatro formas de mirar el mismo vuelo:
//
//   base   todo en la zona de la base (lo de siempre)
//   UTC    todo en UTC
//   custom todo en la zona que elija la persona
//   local  cada hora en la zona del sitio donde ocurre: la firma y la salida
//          en el origen, la llegada en el destino
//
// "Local" es el único que no se puede resolver con una sola zona horaria, y
// por eso está aquí y no en un `Intl.DateTimeFormat(...).format()` suelto.

/**
 * @typedef {"base"|"UTC"|"local"|string} TimeZonePreference
 */

/**
 * ¿La preferencia pide la hora del sitio donde ocurre cada cosa?
 *
 * @param {string} preference
 * @returns {boolean}
 */
export function isLocalMode(preference) {
  return String(preference || "").toLowerCase() === "local";
}

/**
 * Zona horaria del origen de un vuelo.
 *
 * Se prefiere la pierna (trae el IATA), y si no hay piernas se parte el label
 * "MAD-BCN", que es lo que hacen los importadores cuando no traen tramos.
 *
 * @param {{ originIata?: string, label?: string, legs?: Array<{ originIata?: string }> }} event
 * @returns {string} la zona, o "" si no se puede saber
 */
export function getEventOriginTimeZone(event) {
  const iata =
    event?.originIata ||
    event?.legs?.[0]?.originIata ||
    String(event?.label || "").toUpperCase().replace(/\s/g, "").split("-")[0];
  return iata ? getAirportTimeZone(iata) : "";
}

/**
 * Zona horaria del destino de un vuelo.
 *
 * @param {{ destinationIata?: string, label?: string, legs?: Array<{ destinationIata?: string }> }} event
 * @returns {string} la zona, o "" si no se puede saber
 */
export function getEventDestinationTimeZone(event) {
  const legs = event?.legs || [];
  const iata =
    event?.destinationIata ||
    legs.at(-1)?.destinationIata ||
    String(event?.label || "").toUpperCase().replace(/\s/g, "").split("-")[1];
  return iata ? getAirportTimeZone(iata) : "";
}

/**
 * La zona en la que se lee una hora concreta de un evento.
 *
 * @param {object} event
 * @param {"firma"|"salida"|"llegada"} momento
 * @param {string} displayTimeZone la zona que se está usando para el resto
 * @returns {string}
 */
function zoneForMoment(event, momento, displayTimeZone) {
  const zona =
    momento === "llegada"
      ? getEventDestinationTimeZone(event)
      : getEventOriginTimeZone(event);
  // Si el aeropuerto no está en la tabla, se cae a la zona de la vista: mejor
  // una hora en la zona equivocada y marcada como tal que un hueco en blanco.
  return zona || displayTimeZone;
}

/**
 * Hora de un instante según la preferencia elegida.
 *
 * @param {string} instant
 * @param {TimeZonePreference} preference
 * @param {string} displayTimeZone zona ya resuelta para base/UTC/otro
 * @param {object} event el evento del que sale la hora (para "local")
 * @param {"firma"|"salida"|"llegada"} momento
 * @returns {string}
 */
export function formatTimeForPreference(
  instant,
  preference,
  displayTimeZone,
  event,
  momento,
) {
  if (!instant) return "";
  const zone = isLocalMode(preference)
    ? zoneForMoment(event, momento, displayTimeZone)
    : displayTimeZone;
  return formatEventTime(instant, zone);
}

/**
 * La zona que se está viendo para un evento y un momento dados.
 *
 * Es lo que se enseña al lado de la hora: sin ello, "08:05" no dice si son las
 * ocho de la mañana en casa o en el aeropuerto donde se firma.
 *
 * @param {object} event
 * @param {"firma"|"salida"|"llegada"} momento
 * @param {TimeZonePreference} preference
 * @param {string} displayTimeZone
 * @returns {string} el nombre de la zona (p. ej. "Europe/Madrid")
 */
export function getZoneForDisplay(
  event,
  momento,
  preference,
  displayTimeZone,
) {
  if (!isLocalMode(preference)) return displayTimeZone;
  return zoneForMoment(event, momento, displayTimeZone);
}

// Nombres legibles. "Europe/Madrid" no dice nada a nadie; "Madrid (UTC+1)" sí.
const CITY_OVERRIDES = {
  UTC: "UTC",
  "Europe/Madrid": "Madrid",
  "Atlantic/Canary": "Canarias",
  "Europe/London": "Londres",
  "Europe/Paris": "París",
  "Europe/Lisbon": "Lisboa",
  "America/New_York": "Nueva York",
};

/**
 * Pasa el desfase de Intl ("GMT+1", "GMT-5", "GMT+5:30") a "UTC + 1", "UTC - 5".
 *
 * Intl no da el signo de forma uniforme al convertirlo, y un "UTC + -5" es
 * peor que no poner nada.
 *
 * @param {string} offset
 * @returns {string}
 */
function formatearDesfase(offset) {
  const match = String(offset).match(/^GMT([+-])(\d{1,2})(?::?(\d{2}))?$/);
  if (!match) return offset.replace(/^GMT/, "UTC").trim();
  const [, signo, horas, minutos] = match;
  // Los desfases con minutos se leen "UTC + 5:30", no "UTC + 5.5".
  const valor = minutos && Number(minutos) ? `${Number(horas)}:${minutos}` : Number(horas);
  return `UTC ${signo === "-" ? "-" : "+"} ${valor}`;
}

/**
 * Nombre corto y legible de una zona horaria, con su desfase actual.
 *
 * @param {string} timeZone
 * @param {Date} [when] instante para calcular el desfase (por defecto, ahora)
 * @returns {string}
 */
export function describeTimeZone(timeZone, when = new Date()) {
  const zone = normalizeTimeZone(timeZone);
  // UTC se queda en "UTC": "(UTC+0)" no aporta nada.
  if (zone === "UTC") return "UTC";
  const city = CITY_OVERRIDES[zone] || zone.split("/").at(-1).replace(/_/g, " ");
  const offset = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    timeZoneName: "shortOffset",
  })
    .formatToParts(when)
    .find((part) => part.type === "timeZoneName")?.value;
  // shortOffset viene como "GMT+1"; se muestra "UTC + 1", con espacios, para
  // que no parezca que estamos en hora de Greenwich.
  const suffix = offset ? ` (${formatearDesfase(offset)})` : "";
  return `${city}${suffix}`;
}

/**
 * Resumen de en qué zona se está viendo el calendario, para enseñarlo en
 * pantalla.
 *
 * @param {TimeZonePreference} preference
 * @param {{ baseIata?: string, baseTimeZone?: string, displayTimeZone?: string }} options
 * @returns {{ mode: "base"|"UTC"|"local"|"custom", title: string, detail: string }}
 */
export function describeTimeZonePreference(
  preference,
  { baseIata = "", baseTimeZone = "", displayTimeZone = "" } = {},
) {
  if (isLocalMode(preference)) {
    return {
      mode: "local",
      title: "Hora local",
      detail: "Cada hora en el sitio donde ocurre",
    };
  }
  if (preference === "UTC") {
    return { mode: "UTC", title: "UTC", detail: "Hora universal" };
  }
  const zone = normalizeTimeZone(displayTimeZone || baseTimeZone);
  if (!preference || preference === "base") {
    return {
      mode: "base",
      title: `${baseIata || "Base"} · ${describeTimeZone(zone)}`,
      detail: "Hora de la base",
    };
  }
  return {
    mode: "custom",
    title: describeTimeZone(zone),
    detail: "Hora elegida",
  };
}

/**
 * La galleta que dice en qué zona se ven las horas de un evento.
 *
 * El modal enseña la hora de salida, la de llegada y la firma; esta frase es
 * lo único que hace falta para saber de qué zona son. Se escribe una vez y
 * corta: "Horario de Madrid (UTC+1)". Sin la zona no se sabe si "08:05" es la
 * hora de casa o la del aeropuerto, y con un párrafo entero la información se
 * pierde entre el resto.
 *
 * En modo local no se nombra ninguna ciudad: cada extremo va en la zona de su
 * aeropuerto, y decir "Madrid" en un BCN-LGW haría pensar que la llegada
 * también es de Madrid. Ahí la frase es "Horario local", que es como se leen
 * los billetes de avión en todo el mundo.
 *
 * @param {object} event
 * @param {string} preference
 * @param {{ baseIata?: string, baseTimeZone?: string, displayTimeZone?: string }} options
 * @returns {string} "Horario de Madrid (UTC + 1)" o "Horario local"
 */
export function describeHoursBadge(
  event,
  preference,
  { baseIata = "", baseTimeZone = "", displayTimeZone = "" } = {},
) {
  // En local cada hora va en la zona de su aeropuerto, así que no hay una sola
  // ciudad que nombrar: es la convención de los billetes de avión, y basta con
  // decir "Horario local". Poner la ciudad de la firma daba a entender que
  // también la llegada iba en esa zona, y no es así.
  if (isLocalMode(preference)) return "Horario local";
  const zona = getZoneForDisplay(event, "firma", preference, displayTimeZone);
  // El desfase se calcula en la fecha del evento, no en la de hoy: en julio
  // Madrid es UTC+2 y en diciembre UTC+1, y enseñar el de hoy en un vuelo de
  // julio sería mentir por un margen de una hora.
  const instante = event?.firmaAt || event?.startsAt || event?.endsAt;
  const nombre = describeTimeZone(zona, instante ? new Date(instante) : undefined);
  // En base no hace falta repetir el código de la base: ya se dice en Ajustes y
  // el nombre de la ciudad basta para saberlo.
  return `Horario de ${nombre}`;
}

/**
 * ¿Esta hora, tal cual se está mostrando, cae en un día distinto al del evento?
 *
 * Con "local" la llegada se lee en el destino, así que un vuelo que en la base
 * termina el día 3 puede acabar el día 2 (o al revés). El indicador "+1D" hay
 * que calcularlo en la zona en la que se enseña la hora, no en la de la vista.
 *
 * @param {object} event
 * @param {TimeZonePreference} preference
 * @param {string} displayTimeZone
 * @returns {string} "+1D" o ""
 */
export function getDayOffsetForPreference(
  event,
  preference,
  displayTimeZone,
) {
  if (!event?.startsAt || !event?.endsAt) return "";
  const desde = getEventDisplayDate(event, getZoneForDisplay(event, "salida", preference, displayTimeZone));
  const hasta = getEventDisplayDate(
    { startsAt: event.endsAt },
    getZoneForDisplay(event, "llegada", preference, displayTimeZone),
  );
  if (!desde || !hasta) return "";
  const cruzados = Math.round(
    (Date.UTC(hasta.year, hasta.month - 1, hasta.day) -
      Date.UTC(desde.year, desde.month - 1, desde.day)) /
      86_400_000,
  );
  return cruzados > 0 ? `+${cruzados}D` : "";
}
