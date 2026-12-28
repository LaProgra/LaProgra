import { useMemo } from "react";

import { DAY_MINUTES, summarizeDay } from "../../lib/matchCalendar";
import { getDateInTimeZone, getEventDisplayDate } from "../../lib/timeZone";

/* Colores por tipo de coincidencia. Es la única fuente: de aquí leen la barra
 * del mes, la leyenda y el detalle del día, así que no pueden desincronizarse
 * (ya pasó: la tarjeta pintaba la escala en azul y la leyenda en rojo).
 *
 * `barra` es el color puro —se usa con opacidad para que la intensidad diga
 * cuánta gente coincide— y `tono` el texto de la leyenda. */
export const KIND_STYLES = {
  // En vuelo: violeta. Compartir un vuelo es raro y bueno.
  flight: {
    barra: "bg-violet-500",
    tono: "text-violet-600 dark:text-violet-300",
  },
  simulator: {
    barra: "bg-cyan-500",
    tono: "text-cyan-700 dark:text-cyan-300",
  },
  // Escala: rojo. Estar de paso en el mismo aeropuerto exige correr.
  airport: {
    barra: "bg-red-500",
    tono: "text-red-600 dark:text-red-400",
  },
  // En ciudad: gris azulado. Ni bueno ni malo, y es el que falta por decidir.
  city: {
    barra: "bg-slate-500",
    tono: "text-slate-500 dark:text-slate-400",
  },
  // Día libre: verde. Lo que de verdad se busca.
  dayoff: {
    barra: "bg-emerald-500",
    tono: "text-emerald-600 dark:text-emerald-300",
  },
  // Rato libre: naranja. Parecido al día libre, pero es un hueco entre vuelos.
  freetime: {
    barra: "bg-orange-500",
    tono: "text-orange-600 dark:text-orange-400",
  },
};

const TONOS = {
  freetime: { barra: "bg-orange-500", texto: "text-orange-700 dark:text-orange-300" },
  dayoff: { barra: "bg-emerald-500", texto: "text-emerald-700 dark:text-emerald-300" },
  airport: { barra: "bg-red-500", texto: "text-red-700 dark:text-red-300" },
  city: { barra: "bg-slate-500", texto: "text-slate-700 dark:text-slate-300" },
  flight: { barra: "bg-violet-500", texto: "text-violet-700 dark:text-violet-300" },
  simulator: { barra: "bg-cyan-500", texto: "text-cyan-700 dark:text-cyan-300" },
};

/**
 * Barra de 24 h con los ratos comunes de un día.
 *
 * En una casilla del mes no caben tarjetas: caben barras. Cada tramo se
 * coloca en su franja del día, con ancho proporcional a su duración y
 * opacidad según cuánta gente coincide.
 */
export function DayMatchBar({ segments = [], onSelect, ariaLabel }) {
  if (!segments.length) return null;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={ariaLabel}
      className="relative block h-2.5 w-full overflow-hidden rounded-full bg-black/[.06] transition hover:h-3 dark:bg-white/[.10]"
    >
      {segments.map((segment, index) => {
        const tono = TONOS[segment.kind] || TONOS.freetime;
        const izquierda = (segment.start / DAY_MINUTES) * 100;
        const ancho = Math.max(1.5, (segment.minutes / DAY_MINUTES) * 100);
        return (
          <span
            key={`${segment.key}-${index}`}
            className={`absolute inset-y-0 ${tono.barra}`}
            style={{
              left: `${izquierda}%`,
              width: `${ancho}%`,
              // La intensidad es cuántos coinciden: dos personas tenues, todos
              // intensos. Nunca por debajo de lo legible.
              opacity: 0.35 + segment.intensity * 0.65,
            }}
          />
        );
      })}
    </button>
  );
}

/**
 * Una casilla del mes en modo coincidencias.
 *
 * No repite lo que ya dice la rejilla (el número del día): solo se ve la
 * barra de color. El detalle se consulta al tocar el día.
 */
export function MatchDayCell({
  date,
  segments = [],
  isToday,
  isPast,
  isOutsideMonth,
  index,
  isLastRow,
  onSelect,
  dayRef,
}) {
  const resumen = useMemo(() => summarizeDay(segments), [segments]);
  const kinds = [...new Set(segments.map((segment) => segment.kind))];
  const diaLibre = kinds.includes("dayoff");

  const etiqueta = resumen.count
    ? `${date.day}: ${
        diaLibre
          ? "día libre en común"
          : `${resumen.count === 1 ? "1 rato" : `${resumen.count} ratos`} en común`
      }, ${resumen.people.map((persona) => persona.username).join(" y ")}`
    : `${date.day}: sin coincidencias`;

  return (
    <div
      ref={dayRef}
      className={`relative min-h-[82px] border-b border-r border-black/[.055] p-1 dark:border-white/[.06] sm:min-h-[116px] sm:p-1.5 lg:min-h-[132px] ${
        index % 7 === 6 ? "border-r-0" : ""
      } ${isLastRow ? "border-b-0" : ""} ${
        isToday ? "bg-blue-50/40 dark:bg-blue-950/10" : ""
      }`}
    >
      <div
        className={`mb-1 flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold sm:text-xs ${
          isToday
            ? "bg-[#176BFF] text-white"
            : isOutsideMonth
              ? "text-slate-400 dark:text-slate-600"
              : "text-slate-600 dark:text-slate-300"
        }`}
      >
        {date.day}
      </div>

      {resumen.count > 0 && (
        <div className="space-y-1">
          <DayMatchBar
            segments={segments}
            onSelect={() => onSelect(date)}
            ariaLabel={etiqueta}
          />
        </div>
      )}

      {isPast && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 bg-black/[.1] dark:bg-black/[.32]"
        />
      )}
    </div>
  );
}

/* La leyenda del mes: solo los tipos que aparecen, con su nombre.
 *
 * Vive aquí, junto a los colores, y no en la pantalla de amistades: es el
 * calendario quien enseña las coincidencias, y la leyenda tiene que poder
 * seguirle sin que nadie la duplique. */
export function MatchLegend({ kinds = [] }) {
  const presentes = new Set(kinds);
  const items = [
    ["flight", "En vuelo"],
    ["simulator", "Mismo simulador"],
    ["airport", "Escala"],
    ["city", "En ciudad"],
    ["dayoff", "Día libre"],
    ["freetime", "Rato libre"],
  ].filter(([kind]) => presentes.has(kind));
  if (!items.length) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400">
      {items.map(([kind, label]) => (
        <li key={kind} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={`h-2.5 w-2.5 rounded-full ${KIND_STYLES[kind].barra}`}
          />
          <span className={KIND_STYLES[kind].tono}>{label}</span>
        </li>
      ))}
    </ul>
  );
}

/* Los eventos de varias personas, agrupados por día del mes.
 *
 * Vive fuera del componente para poder probarse sin sesión ni amistades, y
 * porque el día hay que sacarlo **en la zona del calendario**: `getDate()` usa
 * la del navegador, así que en un equipo en UTC un vuelo de las 00:30 en
 * Madrid caía en el día anterior.
 *
 * Cada evento se lleva el color de su dueño (`calendarColor`), que permite
 * distinguir los turnos mezclados en la rejilla sin añadir texto al nombre de
 * la actividad. `visibleMonth` y `visibleYear` limitan lo que se pinta, pero no
 * alteran la agenda original: load_friend_schedule también trae el último
 * evento previo al mes como contexto para calcular coincidencias. Un evento
 * sin hora ni día válidos se queda fuera: colocarlo en el día 1 escondía datos
 * rotos en vez de dejarlos ver.
 */
export function buildCalendarEvents(users = [], userIds = [], options = {}) {
  const {
    timeZone,
    colorFor = () => undefined,
    visibleMonth,
    visibleYear,
  } = options;
  return users
    .filter((user) => userIds.includes(user.id))
    .flatMap((user) =>
      (user.events || []).map((event) => ({
        ...event,
        ownerId: user.id,
        calendarColor: colorFor(user.id),
      })),
    )
    .reduce((byDay, event) => {
      const start = event.startsAt ? new Date(event.startsAt).getTime() : NaN;
      const date = Number.isFinite(start)
        ? getEventDisplayDate(event, timeZone)
        : event;
      const eventMonth = Number(date.month);
      const eventYear = Number(date.year);
      // load_friend_schedule incluye el último evento del mes anterior como
      // contexto para calcular presencia y coincidencias. Sigue en matchUsers,
      // pero no debe pintarse como actividad del mes que se está viendo.
      if (
        Number.isFinite(visibleMonth) &&
        Number.isFinite(visibleYear) &&
        Number.isFinite(eventMonth) &&
        Number.isFinite(eventYear) &&
        (eventMonth !== visibleMonth || eventYear !== visibleYear)
      ) {
        return byDay;
      }

      let day = Number(date.day);
      if (!Number.isFinite(day) || day < 1) {
        if (!event.startsAt) return byDay;
        const start = new Date(event.startsAt).getTime();
        if (!Number.isFinite(start)) return byDay;
        day = getDateInTimeZone(timeZone, start).day;
      }
      (byDay[day] ||= []).push(event);
      return byDay;
    }, {});
}

/* Fecha y hora en la zona del calendario, no en la del navegador.
 *
 * Es el fallo de fondo del día 2 de diciembre: el inicio del día es un instante
 * UTC (23:00 del día anterior en Madrid) y leerlo con la zona del navegador
 * mezclaba dos escalas en la misma frase.
 *
 * Los formateadores se cachean: crear uno cuesta caro y aquí se llaman una vez
 * por cada tramo de cada día.
 */
const formateadores = new Map();

export function formatDateTime(value, timeZone) {
  if (!value) return "";
  const fecha = new Date(value);
  if (Number.isNaN(fecha.getTime())) return "";
  const clave = timeZone || "local";
  if (!formateadores.has(clave)) {
    formateadores.set(
      clave,
      new Intl.DateTimeFormat("es-ES", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        ...(timeZone ? { timeZone } : {}),
      }),
    );
  }
  return formateadores.get(clave).format(fecha);
}
