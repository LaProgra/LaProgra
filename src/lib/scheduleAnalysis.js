/**
 * Ruta del evento a partir del label ("MAD-LHR"), o null si no la tiene.
 * @param {{ label?: string }} event
 * @returns {string|null}
 */
export function getEventRoute(event) {
  const value = String(event?.label || "").toUpperCase().replace(/\s/g, "");
  return /^[A-Z]{3}-[A-Z]{3}$/.test(value) ? value : null;
}

// Qué es un día libre.
//
// La pregunta parece simple y no lo es: las aerolíneas llaman al descanso de
// mil formas ("L", "D", "VACACIONES", "ASUNTOS PROPIOS", "DESC."…) y la
// próxima será otra que nadie ha previsto. Por eso aquí no hay una lista de
// palabras que mantener: se combina lo que ya trae el dato con una regla por
// defecto que no depende de ninguna aerolínea.
//
// Las tres reglas, por orden de fiabilidad:
//
//   1. Si todos los eventos del día son de descanso (`type === "rest"`), el día
//      es libre. Los importadores ya clasifican así: Swiftair con los códigos de
//      swt_codes.csv (D, L, V, X…), Vueling con su tabla, Iberia por el asunto.
//      Esto es el dato estructurado, no una adivinanza.
//
//   2. Si el día tiene algo que no es descanso y eso implica trabajo (vuelo,
//      simulador, curso, oficina, reserva), es día trabajado.
//
//   3. Si tiene algo que no encaja en ninguno de los dos casos (un evento
//      manual, una etiqueta que no conocemos), se decide por defecto: el día
//      está trabajado. Es la opción conservadora y además la que mantiene los
//      números actuales: antes cualquier evento restaba del total de libres.
//      Quien tenga un caso raro puede contestar la pregunta que hace el
//      resumen, y entonces se lee la respuesta guardada.

// Un trabajo "obvio": no hace falta interpretar nada.
export const DEFINITE_WORK_TYPES = new Set(["training", "reserve", "duty"]);
export const REST_TYPE = "rest";

const WORK_WORDS =
  /\b(?:SIM|SIMULADOR|LPC|OPC|IMAG|IMAGINARIA|CURSO|OFICINA|VUELO|RESERVA|COURSE|OFFICE)\b/;

/**
 * ¿Este evento implica trabajo?
 *
 * @param {{ type?: string, flightNumber?: string, label?: string, desc?: string, description?: string, legs?: unknown[] }} event
 * @param {Set<string>} [restCodes] etiquetas que el usuario ha marcado como descanso
 * @returns {boolean}
 */
export function isWorkEvent(event, restCodes = new Set()) {
  if (!event) return false;

  const label = String(event.label || "").trim().toUpperCase();

  // Lo que el usuario dijo una vez manda sobre todo lo demás: si ha marcado
  // "ASUNTOS PROPIOS" como descanso, lo es aunque el importador no lo sepa.
  if (restCodes.has(label)) return false;

  if (event.type === REST_TYPE) return false;

  // Vuelo o cualquier cosa que el importador marcó explícitamente como trabajo.
  if (event.flightNumber) return true;
  if (Array.isArray(event.legs) && event.legs.length > 0) return true;
  if (getEventRoute(event)) return true;
  if (DEFINITE_WORK_TYPES.has(event.type)) return true;

  // Etiquetas que suenan a trabajo aunque el tipo no lo diga.
  const text = `${label} ${event.desc || event.description || ""}`.toUpperCase();
  return WORK_WORDS.test(text);
}

// Antes de reescribir este módulo, `isProgrammedActivity` vivía aquí y lo usan
// el resumen y scheduleService. Se mantiene como fachada para no romper nada;
// ahora delega en isWorkEvent, que conoce también el descanso explícito.
/**
 * @param {{ type?: string, flightNumber?: string, label?: string, desc?: string, description?: string, legs?: unknown[] }} event
 * @returns {boolean}
 */
export function isProgrammedActivity(event) {
  return isWorkEvent(event);
}

/**
 * ¿Este evento es de descanso?
 * Es el complemento exacto de `isWorkEvent` para los eventos clasificados.
 *
 * @param {{ type?: string }} event
 * @returns {boolean}
 */
export function isRestEvent(event) {
  return event?.type === REST_TYPE;
}

/**
 * ¿Es libre este día del mes?
 *
 * Un día es libre si no tiene ningún evento de trabajo. Los días sin eventos
 * también lo son: nadie ha programado nada.
 *
 * @param {number} day 1..31
 * @param {{ month: number, year: number, type?: string }[]} eventsOfDay
 * @param {Set<string>} [restCodes]
 * @returns {boolean}
 */
export function isFreeDay(eventsOfDay, restCodes = new Set()) {
  return !(eventsOfDay || []).some((event) => isWorkEvent(event, restCodes));
}

/**
 * Número de días libres del mes.
 *
 * @param {{ month: number, year: number }[]} schedule mapa día -> eventos, o lista plana
 * @param {{ month: number, year: number }} period
 * @param {(event: object) => number} dayOf día del mes en que cae el evento (ya en la zona del usuario)
 * @param {Set<string>} [restCodes]
 * @returns {number}
 */
export function countFreeDays(schedule, period, dayOf, restCodes = new Set()) {
  const daysInMonth = new Date(period.year, period.month, 0).getDate();
  const workedDays = new Set();

  Object.values(schedule || {}).forEach((events) => {
    (events || []).forEach((event) => {
      if (!isWorkEvent(event, restCodes)) return;
      const day = dayOf(event);
      if (day >= 1 && day <= daysInMonth) workedDays.add(day);
    });
  });

  return daysInMonth - workedDays.size;
}

/**
 * Etiquetas de un mes que no sabemos clasificar y que aparecen como trabajo.
 *
 * Son las candidatas a preguntar: eventos con `type: "duty"` (el cajón de
 * sastre del importador) que no son vuelos ni suenan a trabajo conocido.
 * Si el importador ya dijo "rest" o "training", no hay nada que preguntar.
 *
 * Devuelve como mucho una por etiqueta, con el número de días afectados, de
 * más frecuente a menos: es más útil preguntar por lo que se repite.
 *
 * @param {Array<object>} events eventos del mes
 * @param {Set<string>} [restCodes] las que el usuario ya contestó
 * @returns {Array<{ label: string, days: number, sample: object }>}
 */
export function ambiguousRestLabels(events, restCodes = new Set()) {
  const porEtiqueta = new Map();

  (events || []).forEach((event) => {
    const label = String(event?.label || "").trim().toUpperCase();
    if (!label) return;
    // Ya contestado, o el importador lo tiene claro.
    if (restCodes.has(label)) return;
    if (event.type === REST_TYPE) return;
    // Un vuelo es trabajo, sin discusión.
    if (event.flightNumber) return;
    if (Array.isArray(event.legs) && event.legs.length > 0) return;
    if (getEventRoute(event)) return;
    // Reserva y formación también son trabajo y el importador ya las marcó.
    if (event.type !== "duty") return;
    // Si suena a trabajo conocido, no molestamos.
    if (isWorkEvent({ ...event, type: undefined })) return;

    const actual = porEtiqueta.get(label) || { label, days: new Set(), sample: event };
    actual.days.add(event.day);
    porEtiqueta.set(label, actual);
  });

  return [...porEtiqueta.values()]
    .map(({ label, days, sample }) => ({ label, days: days.size, sample }))
    .sort((left, right) => right.days - left.days || left.label.localeCompare(right.label));
}
