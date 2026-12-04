import { formatEventTime, getDateInTimeZone } from "./timeZone";

// Métricas del resumen que no son simples cuentas de días.
//
// Viven aquí, fuera de la pantalla, porque tienen trampa y conviene poder
// probarlas sin montar React.

// A partir de qué hora una llegada se considera "tarde". Es la misma hora que
// anuncia la tarjeta: si se cambia aquí, cambia el texto de la pantalla.
export const HORA_LLEGADA_TARDE = 23;

/**
 * ¿Este vuelo llega de noche?
 *
 * El caso que se escapaba: un vuelo que aterriza a las 00:13. Su hora local es
 * "00", así que un filtro de "hora >= 23" lo dejaba fuera, aunque para quien
 * lo vive es la llegada más tarde del mes: salió por la noche y acabó de
 * madrugada.
 *
 * Por eso no se mira la hora suelta, sino la hora y el día:
 *   · Si llega a las 23:00 o más, es tarde.
 *   · Si llega de madrugada (antes de las 04:00) pero salió el día anterior,
 *     también: es la cola de un día que se alargó.
 *
 * La segunda condición necesita la salida. Sin ella no se puede distinguir un
 * vuelo que acabó a la 01:00 de uno que despegó a esa hora, y contarlo mal por
 * exceso sería peor que no contarlo.
 *
 * @param {{ flightNumber?: string, type?: string, startsAt?: string|null, endsAt?: string|null }} event
 * @param {string} timeZone
 * @returns {boolean}
 */
export function isLateArrival(event, timeZone) {
  if (!event?.endsAt) return false;
  // Solo vuelos: un curso o una oficina que acaben tarde no son llegadas.
  if (!event.flightNumber) return false;
  if (event.type === "rest") return false;

  const hora = Number(formatEventTime(event.endsAt, timeZone).slice(0, 2));
  if (!Number.isFinite(hora)) return false;

  if (hora >= HORA_LLEGADA_TARDE) return true;
  if (hora >= 4) return false;

  // Madrugada: solo cuenta si el vuelo venía del día anterior.
  if (!event.startsAt) return false;
  const salida = getDateInTimeZone(timeZone, event.startsAt);
  const llegada = getDateInTimeZone(timeZone, event.endsAt);
  if (!salida || !llegada) return false;

  return (
    salida.year !== llegada.year ||
    salida.month !== llegada.month ||
    salida.day !== llegada.day
  );
}

/**
 * Cuántos vuelos llegan de noche.
 *
 * @param {object[]} events
 * @param {string} timeZone
 * @returns {number}
 */
export function countLateArrivals(events, timeZone) {
  return (events || []).filter((event) => isLateArrival(event, timeZone)).length;
}

// A partir de qué hora una salida se considera "madrugón".
export const HORA_SALIDA_MADRUGON = 8;

/**
 * ¿Este vuelo obliga a madrugar?
 *
 * Mismo problema que con las llegadas, pero al revés: se mira solo la hora de
 * salida, y un vuelo que despega a las 06:00 de la mañana del día siguiente a
 * una noche de trabajo no es lo mismo que uno que despega a las 06:00 tras
 * haber dormido. Aquí basta con la hora: antes de las 08:00 es madrugón, salga
 * el día que salga.
 *
 * Solo cuentan vuelos: un curso que empieza a las 07:00 no es un madrugón de
 * vuelo, y contarlo inflaría la cifra.
 *
 * @param {{ flightNumber?: string, type?: string, startsAt?: string|null }} event
 * @param {string} timeZone
 * @returns {boolean}
 */
export function isEarlyDeparture(event, timeZone) {
  if (!event?.startsAt) return false;
  if (!event.flightNumber) return false;
  if (event.type === "rest") return false;

  const hora = Number(formatEventTime(event.startsAt, timeZone).slice(0, 2));
  return Number.isFinite(hora) && hora < HORA_SALIDA_MADRUGON;
}

/**
 * Cuántos vuelos obligan a madrugar.
 *
 * @param {object[]} events
 * @param {string} timeZone
 * @returns {number}
 */
export function countEarlyDepartures(events, timeZone) {
  return (events || []).filter((event) => isEarlyDeparture(event, timeZone)).length;
}
