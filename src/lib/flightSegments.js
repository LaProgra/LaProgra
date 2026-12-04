import { getEventRoute } from "./scheduleAnalysis";

// Qué es un vuelo, en un solo sitio.
//
// Esto vivía dentro de scheduleService.js (para la comparación entre amigos) y
// el resumen tenía su propia versión, peor: solo miraba el `label`. Con dos
// definiciones, la misma persona podía aparecer con dos números distintos
// según la pantalla.
//
// La regla es la misma que en el parser: si el evento trae piernas, mandan las
// piernas; si no, se recurre al label "MAD-LHR". Las piernas son el dato real
// (las escribe el importador y el sync), el label es el respaldo.

const ROUTE_LABEL = /^[A-Z]{3}-[A-Z]{3}$/;

/**
 * Tramos de vuelo de un evento, en orden.
 *
 * @param {{
 *   legs?: Array<{ sequence?: number, flightNumber?: string, originIata?: string, destinationIata?: string, departureAt?: string, arrivalAt?: string }>,
 *   label?: string, flightNumber?: string, startsAt?: string, endsAt?: string
 * }} event
 * @returns {Array<{
 *   originIata: string, destinationIata: string, flightNumber: string,
 *   departureAt: number|null, arrivalAt: number|null,
 *   route: string, sequence: number
 * }>}
 */
export function flightSegments(event) {
  if (!event) return [];

  const legs = [...(event.legs || [])].sort(
    (left, right) => (left.sequence ?? 0) - (right.sequence ?? 0),
  );

  if (legs.length) {
    return legs
      .filter((leg) => leg.departureAt && leg.arrivalAt)
      .map((leg, index) => {
        const origin = String(leg.originIata || "").toUpperCase();
        const destination = String(leg.destinationIata || "").toUpperCase();
        return {
          originIata: origin,
          destinationIata: destination,
          flightNumber: leg.flightNumber || event.flightNumber || "",
          departureAt: leg.departureAt ? new Date(leg.departureAt).getTime() : null,
          arrivalAt: leg.arrivalAt ? new Date(leg.arrivalAt).getTime() : null,
          route: `${origin}-${destination}`,
          sequence: leg.sequence ?? index + 1,
        };
      });
  }

  // Respaldo: eventos sin piernas (los manuales, o datos antiguos).
  const route = getEventRoute(event);
  if (!route || !event.startsAt || !event.endsAt || !event.flightNumber) return [];
  if (!ROUTE_LABEL.test(route)) return [];

  const [origin, destination] = route.split("-");
  return [{
    originIata: origin,
    destinationIata: destination,
    flightNumber: event.flightNumber,
    departureAt: new Date(event.startsAt).getTime(),
    arrivalAt: new Date(event.endsAt).getTime(),
    route,
    sequence: 1,
  }];
}

/**
 * ¿Es un tramo utilizable? (horas válidas y con sentido)
 *
 * @param {{ departureAt: number|null, arrivalAt: number|null }} segment
 * @returns {boolean}
 */
export function isUsableSegment(segment) {
  return (
    Number.isFinite(segment?.departureAt) &&
    Number.isFinite(segment?.arrivalAt) &&
    segment.arrivalAt > segment.departureAt
  );
}

/**
 * Todos los tramos de una lista de eventos, como lista plana.
 * Cada tramo conserva una referencia al evento del que salió.
 *
 * @param {Array<object>} events
 * @returns {Array<ReturnType<typeof flightSegments>[number] & { event: object }>}
 */
export function flightSegmentsOf(events) {
  return (events || []).flatMap((event) =>
    flightSegments(event).map((segment) => ({ ...segment, event })),
  );
}
