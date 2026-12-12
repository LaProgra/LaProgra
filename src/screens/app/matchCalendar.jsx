import { useMemo } from "react";

import { DAY_MINUTES, summarizeDay } from "../../lib/matchCalendar";

/* Colores por tipo de coincidencia, los mismos que la leyenda de CompareView.
 * Se usan con opacidad para que la intensidad diga cuánta gente coincide sin
 * cambiar el significado del color. */
const TONOS = {
  freetime: { barra: "bg-orange-500", texto: "text-orange-700 dark:text-orange-300" },
  dayoff: { barra: "bg-emerald-500", texto: "text-emerald-700 dark:text-emerald-300" },
  airport: { barra: "bg-red-500", texto: "text-red-700 dark:text-red-300" },
  city: { barra: "bg-slate-500", texto: "text-slate-700 dark:text-slate-300" },
  flight: { barra: "bg-violet-500", texto: "text-violet-700 dark:text-violet-300" },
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
 * No repite lo que ya dice la rejilla (el número del día) y no satura: una
 * barra, y como mucho cuántos tramos hay. El detalle se ve al tocar el día.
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
          {/* Solo lo imprescindible: el tipo y cuántos. Los nombres y las
              horas están en el detalle del día, donde caben. */}
          <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
            {kinds.slice(0, 2).map((kind) => (
              <span
                key={kind}
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${TONOS[kind].barra}`}
              />
            ))}
            {diaLibre ? (
              <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 sm:text-[11px]">
                Día libre
              </span>
            ) : (
              <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 sm:text-[11px]">
                {resumen.count === 1 ? "1 rato" : `${resumen.count} ratos`}
              </span>
            )}
          </div>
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
