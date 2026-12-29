/**
 * Las coincidencias, vistas como calendario.
 *
 * El calendario mensual no puede enseñar una tarjeta por coincidencia: en una
 * casilla de 80 px no caben. Lo que sí cabe es una barra de 24 h por día con
 * los ratos comunes pintados dentro, y el ancho de cada trozo como duración.
 *
 * Este módulo no calcula coincidencias — eso ya está en `friendMatches.js` con
 * todas sus reglas (mismo sitio, firma, umbral, día libre). Aquí solo se
 * colocan en la rejilla del mes y se cuenta cuánta gente coincide en cada
 * tramo.
 */

import { getDateInTimeZone, zonedDateTimeToUtc } from "./timeZone";

/** Minutos de un día. El eje de la barra. */
export const DAY_MINUTES = 24 * 60;

/** Meses presentes en la rejilla mensual (lunes a domingo), incluidos los
 * adyacentes que aportan días visibles antes o después del mes seleccionado. */
export function getCalendarGridMonths(month, year) {
  const firstOffset = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();
  const trailingDays = (7 - ((firstOffset + daysInMonth) % 7)) % 7;
  const months = [];
  if (firstOffset > 0) {
    const previous = new Date(year, month - 2, 1);
    months.push({ month: previous.getMonth() + 1, year: previous.getFullYear() });
  }
  months.push({ month, year });
  if (trailingDays > 0) {
    const next = new Date(year, month, 1);
    months.push({ month: next.getMonth() + 1, year: next.getFullYear() });
  }
  return months;
}

/** Cuántos tipos de coincidencia se pueden pintar en una casilla. */
const TIPOS = ["freetime", "dayoff", "airport", "city", "flight", "simulator"];

/**
 * De qué tipo es un grupo, en el vocabulario del calendario.
 *
 * Un día libre completo no es un rato: ocupa el día entero y se pinta lleno.
 * Los ratos libres son trozos dentro del día.
 */
function tipoDe(grupo) {
  return TIPOS.includes(grupo.locationType) ? grupo.locationType : "airport";
}

function partesDeIntervalo(startAt, endAt, timeZone) {
  const partes = [];
  let cursor = new Date(startAt).getTime();
  const fin = new Date(endAt).getTime();
  if (!Number.isFinite(cursor) || !Number.isFinite(fin) || fin <= cursor) return partes;

  while (cursor < fin) {
    const fecha = getDateInTimeZone(timeZone, cursor);
    const siguiente = new Date(Date.UTC(fecha.year, fecha.month - 1, fecha.day + 1));
    const medianoche = new Date(
      zonedDateTimeToUtc(
        {
          year: siguiente.getUTCFullYear(),
          month: siguiente.getUTCMonth() + 1,
          day: siguiente.getUTCDate(),
        },
        "00:00",
        timeZone,
      ),
    ).getTime();
    const tramoFin = Math.min(fin, medianoche);
    if (tramoFin <= cursor) break;
    partes.push({
      localDate: dayKeyOf(fecha.year, fecha.month, fecha.day),
      startAt: new Date(cursor).toISOString(),
      endAt: new Date(tramoFin).toISOString(),
    });
    cursor = tramoFin;
  }
  return partes;
}

/** Quiénes participan en esta coincidencia concreta, con nombre. */
function personasDe(match) {
  const porId = new Map();
  (match?.participants || []).forEach((persona) => {
    if (!porId.has(persona.id)) {
      porId.set(persona.id, {
        id: persona.id,
        username: persona.username,
      });
    }
  });
  return [...porId.values()];
}

/**
 * Convierte los grupos de un mes en tramos por día.
 *
 * Devuelve un mapa `AAAA-M-D` → lista de tramos, donde cada tramo tiene:
 *
 * - `kind`: `freetime` | `dayoff` | `airport` | `city` | `flight`.
 * - `start` y `end`: minutos desde medianoche (0 a 1440). Un día libre es
 *   `0 → 1440`.
 * - `minutes`: duración, para el ancho.
 * - `people`: quiénes coinciden.
 * - `intensity`: de 0 a 1, cuántos coinciden respecto al total. Pinta la
 *   opacidad.
 * - `all`: si coinciden todos los seleccionados.
 * - `place`: el sitio, cuando se conoce.
 * - `key`: identidad estable del grupo de origen, para poder abrir su detalle.
 *
 * @param {object[]} grupos grupos de `groupFriendMatches`
 * @param {object} opciones
 * @param {number} opciones.peopleCount cuántas personas se comparan (tú incluido)
 * @param {string} opciones.timeZone zona del calendario
 * @param {boolean} opciones.includePartialDayoffs incluir días libres de solo
 *   parte del grupo (solo se usa en el detalle diario)
 */
export function buildMonthSegments(grupos = [], options = {}) {
  const {
    peopleCount = 2,
    timeZone = "Europe/Madrid",
    includePartialDayoffs = false,
  } = options;
  const total = Math.max(2, peopleCount);
  const porDia = new Map();

  const añadir = (clave, tramo) => {
    if (!porDia.has(clave)) porDia.set(clave, []);
    porDia.get(clave).push(tramo);
  };

  (grupos || []).forEach((grupo) => {
    const kind = tipoDe(grupo);
    const base = {
      key: grupo.key,
      kind,
      place:
        grupo.airportIata ||
        grupo.city ||
        (kind === "flight" ? grupo.flightNumber : null) ||
        (kind === "simulator" ? grupo.simulatorLabel : null) ||
        null,
      locationType: grupo.locationType,
    };

    // Cada match puede corresponder a una pareja distinta dentro del mismo
    // grupo. La intensidad y la lista de personas pertenecen a ese match, no
    // a la unión de todos los participantes de la tarjeta agrupada.
    const datosDeMatch = (match) => {
      const people = personasDe(match);
      return {
        ...base,
        people,
        intensity: Math.min(1, people.length / total),
        all: people.length >= total,
      };
    };

    // Una barra de día libre en la vista mensual significa que todo el grupo
    // está libre el día entero. Si solo libra un subconjunto, esa coincidencia
    // se conserva para el detalle, pero no debe representar a todo el grupo.
    if (kind === "dayoff") {
      (grupo.matches || []).forEach((match) => {
        const tramo = datosDeMatch(match);
        if (!includePartialDayoffs && !tramo.all) return;
        añadir(grupo.date, {
          ...tramo,
          start: 0,
          end: DAY_MINUTES,
          minutes: DAY_MINUTES,
        });
      });
      return;
    }

    // Una coincidencia con inicio y fin conocidos se parte por día: un rato
    // que cruza la medianoche pertenece a los dos.
    if (grupo.matches?.length) {
      grupo.matches.forEach((match) => {
        const tramoBase = datosDeMatch(match);
        // El motor siempre rellena `freeDays` (el reparto del rato por día).
        // Un rato sin él no tiene día al que pertenecer: se ignora en vez de
        // adivinar cuál es.
        const trozos = (match.freeDays || []).length
          ? match.freeDays.map((parte) => ({
              date: parte.localDate,
              startAt: parte.startAt,
              endAt: parte.endAt,
            }))
          : ["flight", "simulator"].includes(kind)
            ? partesDeIntervalo(match.startedAt, match.endedAt, timeZone).map((parte) => ({
                date: parte.localDate,
                startAt: parte.startAt,
                endAt: parte.endAt,
              }))
            : [];

        trozos.forEach((trozo) => {
          if (!trozo.date || !trozo.startAt || !trozo.endAt) return;
          const desde = minutosDelDia(trozo.startAt, timeZone);
          const hasta = minutosDelDia(trozo.endAt, timeZone);
          // Un tramo que acaba justo a medianoche mide hasta el final del día.
          const fin = hasta <= desde ? DAY_MINUTES : hasta;
          if (fin <= desde) return;
          añadir(trozo.date, {
            ...tramoBase,
            start: desde,
            end: fin,
            minutes: fin - desde,
          });
        });
      });
      return;
    }

    // Sin tramos con hora (una escala sin `matches`, por ejemplo): el grupo
    // ya trae su ventana.
    if (grupo.matches?.length === 0 && grupo.date) return;
  });

  // Dentro de un día, los tramos van en orden temporal y sin solaparse en la
  // pintura: si dos coincidencias comparten franja, la más intensa manda.
  porDia.forEach((tramos, clave) => {
    porDia.set(clave, depurarDia(tramos));
  });

  return porDia;
}

/** Día del mes (`AAAA-MM-DD`) a partir de una fecha local.
 *
 * Con cero delante, igual que `localDate` en el resto del proyecto. Sin él,
 * la clave que genera el calendario no coincidía con la que genera el motor
 * de coincidencias y el día salía siempre vacío.
 */
export function dayKeyOf(year, month, day) {
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${year}-${mm}-${dd}`;
}

/**
 * Minutos desde la medianoche de un instante, en la zona del calendario.
 *
 * Se calcula sobre el reloj de la zona, no sobre UTC: las 14:05 de Madrid son
 * las 845 en el eje, se cambie la hora o no.
 */
export function minutosDelDia(iso, timeZone) {
  const partes = new Intl.DateTimeFormat("en-GB", {
    timeZone: timeZone || "Europe/Madrid",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const valor = (tipo) => Number(partes.find((p) => p.type === tipo)?.value || 0);
  return valor("hour") * 60 + valor("minute");
}

/**
 * Quita solapes dentro de un día.
 *
 * En una casilla estrecha no se pueden pintar dos barras superpuestas y que se
 * entiendan. Cuando dos tramos comparten franja se queda el que afecta a más
 * gente, y el otro se recorta o se descarta. El detalle del día sí los enseña
 * todos.
 */
function depurarDia(tramos) {
  if (tramos.length <= 1) return tramos;

  // Un día libre completo solo manda si lo comparte todo el grupo seleccionado.
  // Si faltan participantes, una coincidencia parcial de día libre no debe
  // tapar los ratos libres reales de todos antes o después de un vuelo.
  const diaLibreDeTodos = tramos.find(
    (tramo) => tramo.kind === "dayoff" && tramo.all,
  );
  if (diaLibreDeTodos) return [diaLibreDeTodos];

  const ordenados = [...tramos].sort(
    (a, b) =>
      b.intensity - a.intensity || b.minutes - a.minutes || a.start - b.start,
  );
  const elegidos = [];
  ordenados.forEach((tramo) => {
    const solapa = elegidos.some(
      (otro) => tramo.start < otro.end && tramo.end > otro.start,
    );
    if (!solapa) elegidos.push(tramo);
  });
  return elegidos.sort((a, b) => a.start - b.start);
}

/**
 * Resumen de un día para la casilla: cuántos tramos, cuánto suman y quiénes.
 *
 * La casilla no puede contar la historia entera, pero sí lo justo para que se
 * sepa si ese día merece un toque.
 */
export function summarizeDay(tramos = []) {
  if (!tramos.length) {
    return { count: 0, minutes: 0, people: [], strongest: null };
  }
  const gente = new Map();
  tramos.forEach((tramo) =>
    (tramo.people || []).forEach((persona) => {
      if (!gente.has(persona.id)) gente.set(persona.id, persona);
    }),
  );
  const strongest = tramos.reduce(
    (mejor, tramo) => (tramo.intensity > mejor.intensity ? tramo : mejor),
    tramos[0],
  );
  return {
    count: tramos.length,
    minutes: tramos.reduce((suma, tramo) => suma + tramo.minutes, 0),
    people: [...gente.values()],
    strongest,
  };
}

/**
 * Fila del día para la vista diaria: por persona, sus actividades y las
 * franjas en que coincide.
 *
 * Devuelve una fila por persona con sus bloques en minutos del día, más las
 * franjas comunes que cruzan todas las filas. Es lo que permite contestar
 * «quién, a qué hora y cuánto» de un vistazo.
 *
 * @param {object[]} users personas a pintar: `{ id, username, events }`
 * @param {object[]} grupos coincidencias del mes
 * @param {object} opciones `{ year, month, day, timeZone }`
 */
export function buildDayTimeline(users = [], grupos = [], options = {}) {
  const { year, month, day, timeZone = "Europe/Madrid" } = options;
  const clave = dayKeyOf(year, month, day);

  // Solo las actividades que tocan **este** día: sin esto se pintaban todas
  // las del mes apiladas en la misma fila.
  const claveDia = dayKeyOf(year, month, day);
  const fechaLocal = (instante) =>
    new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(instante));
  const delDia = (event) => {
    if (!event.startsAt) return false;
    const inicio = new Date(event.startsAt).getTime();
    if (!Number.isFinite(inicio)) return false;
    const diaInicio = fechaLocal(inicio);
    if (diaInicio === claveDia) return true;
    // Un vuelo que cruza la medianoche sigue en el aire al empezar el día.
    const fin = event.endsAt ? new Date(event.endsAt).getTime() : inicio;
    if (!Number.isFinite(fin) || fin <= inicio) return false;
    const diaFin = fechaLocal(fin - 1);
    return diaInicio < claveDia && diaFin >= claveDia;
  };

  const filas = users.map((user) => ({
    id: user.id,
    username: user.username,
    blocks: (user.events || [])
      .filter(delDia)
      .map((event) => {
        const diaInicio = fechaLocal(new Date(event.startsAt).getTime());
        const diaFin = event.endsAt
          ? fechaLocal(new Date(event.endsAt).getTime())
          : diaInicio;
        const start =
          diaInicio < claveDia
            ? 0
            : minutosDelDia(event.startsAt, timeZone);
        const end =
          diaFin > claveDia
            ? DAY_MINUTES
            : minutosDelDia(event.endsAt, timeZone);
        return { event, start, end };
      })
      .filter((block) => block.end > block.start),
  }));

  const segments = (buildMonthSegments(grupos, {
    peopleCount: users.length,
    timeZone,
    // El detalle diario sí conserva las coincidencias de un subconjunto: las
    // franjas se dibujan solo en las filas de sus participantes.
    includePartialDayoffs: true,
  }).get(clave) || []).sort((a, b) => a.start - b.start);

  return { clave, filas, segments };
}
