import { useEffect, useMemo, useRef, useState } from "react";
import { Globe2, X } from "lucide-react";

import { DAY_MINUTES, buildDayTimeline } from "../../lib/matchCalendar";

/* Las mismas horas de referencia en todas las filas, para que se puedan
 * comparar de un vistazo. Cada 6 h en móvil, cada 3 h en escritorio. */
const HORAS = [0, 3, 6, 9, 12, 15, 18, 21, 24];

const hm = (minutos) => {
  const h = Math.floor(minutos / 60) % 24;
  const m = minutos % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};

const TONOS = {
  freetime: "bg-orange-500/25 border-orange-500",
  dayoff: "bg-emerald-500/25 border-emerald-500",
  airport: "bg-red-500/25 border-red-500",
  city: "bg-slate-500/20 border-slate-500",
  flight: "bg-violet-500/20 border-violet-500",
  simulator: "bg-cyan-500/20 border-cyan-500",
};

const NOMBRES = {
  freetime: "Rato libre",
  dayoff: "Día libre",
  airport: "Escala",
  city: "En ciudad",
  flight: "Mismo vuelo",
  simulator: "Mismo simulador",
};

/**
 * El día, hora a hora.
 *
 * Una fila por persona con sus actividades; cada franja común aparece solo en
 * las filas de quienes participan. Así se ve **quién** coincide, no solo que
 * hay coincidencia.
 */
export function DayTimeline({
  year,
  month,
  day,
  users = [],
  groups = [],
  timeZone,
  timeZoneLabel = "",
  // Sin paleta, cada fila saca su color del tipo: así el detalle nunca se
  // queda sin pintar por olvidar pasar la prop.
  colorFor = () => ({}),
  onClose,
  onSelectMatch,
}) {
  const [detalle, setDetalle] = useState(null);
  const detalleRef = useRef(null);

  useEffect(() => {
    if (!detalle) return undefined;
    const cerrarDetalleFuera = (event) => {
      if (!detalleRef.current?.contains(event.target)) setDetalle(null);
    };
    document.addEventListener("pointerdown", cerrarDetalleFuera);
    return () => document.removeEventListener("pointerdown", cerrarDetalleFuera);
  }, [detalle]);

  // Esc para cerrar, y el fondo no se mueve mientras el día está abierto: en
  // móvil el modal ocupa la pantalla y el scroll de debajo se quedaba pegado.
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      // Esc cierra primero el detalle; si no hay, el día entero.
      setDetalle((actual) => {
        if (actual) return null;
        onClose?.();
        return null;
      });
    };
    document.addEventListener("keydown", onKey);
    const anterior = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = anterior;
    };
  }, [onClose]);

  const { filas, segments } = useMemo(
    () => buildDayTimeline(users, groups, { year, month, day, timeZone }),
    [users, groups, year, month, day, timeZone],
  );

  const fecha = new Intl.DateTimeFormat("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone,
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));

  const totalCoincidencias = segments.length;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/40 sm:items-center sm:p-5"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="day-timeline-title"
        className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-[22px] border border-black/[.08] bg-white shadow-2xl dark:border-white/[.1] dark:bg-[#14171A] sm:rounded-[22px]"
      >
        <header className="flex items-start justify-between gap-3 border-b border-black/[.06] px-4 py-3 dark:border-white/[.07]">
          <div className="min-w-0">
            <h2
              id="day-timeline-title"
              className="truncate text-base font-semibold capitalize"
            >
              {fecha}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {totalCoincidencias
                ? `${totalCoincidencias} ${totalCoincidencias === 1 ? "franja en común" : "franjas en común"}`
                : "Sin coincidencias este día"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-black/[.05] dark:text-slate-400 dark:hover:bg-white/[.07]"
          >
            <X size={18} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {/* Regla de horas, compartida por todas las filas. */}
          <div className="relative mb-1 ml-[72px] h-4 sm:ml-[104px]">
            {HORAS.map((hora) => (
              <span
                key={hora}
                className={`absolute -translate-x-1/2 text-[10px] tabular-nums text-slate-400 ${
                  hora === 0 || hora === 24 ? "font-semibold" : ""
                }`}
                style={{ left: `${(hora / 24) * 100}%` }}
              >
                {String(hora % 24).padStart(2, "0")}
              </span>
            ))}
          </div>

          <div className="space-y-1.5">
            {filas.map((fila) => {
              const paleta = colorFor(fila.id);
              const colorPersonalizado = typeof paleta === "string" ? paleta : null;
              return (
                <div key={fila.id} className="flex items-center gap-2">
                  <div className="flex w-[72px] shrink-0 items-center gap-1.5 sm:w-[104px]">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ background: colorPersonalizado || paleta.solid || paleta.dot }}
                    />
                    <span className="truncate text-[11px] font-medium sm:text-xs">
                      {fila.username}
                    </span>
                  </div>
                  <div className="relative h-7 flex-1 overflow-hidden rounded-md bg-black/[.04] dark:bg-white/[.05]">
                    {/* Cada coincidencia solo aparece en las filas de sus
                        participantes: una pareja no implica que coincida todo
                        el grupo seleccionado. */}
                    {segments
                      .filter((segment) =>
                        segment.people.some((person) => person.id === fila.id),
                      )
                      .map((segment, index) => (
                        <button
                          key={`${segment.key}-${index}`}
                          type="button"
                          onClick={() => setDetalle(segment)}
                          aria-label={`${NOMBRES[segment.kind]} de ${hm(segment.start)} a ${hm(segment.end)}`}
                          className={`absolute inset-y-0 border-x ${TONOS[segment.kind]}`}
                          style={{
                            left: `${(segment.start / DAY_MINUTES) * 100}%`,
                            width: `${Math.max(0.6, (segment.minutes / DAY_MINUTES) * 100)}%`,
                          }}
                        />
                      ))}
                    {/* Actividades de la persona en esa fila. */}
                    {fila.blocks.map((block, index) => (
                      <button
                        key={`${block.event.id || index}`}
                        type="button"
                        onClick={() =>
                          setDetalle({
                            kind: "activity",
                            event: block.event,
                            start: block.start,
                            end: block.end,
                          })
                        }
                        aria-label={`Actividad: ${detailLabel(block.event)}`}
                        className={`absolute inset-y-1 rounded-sm border border-white/40 shadow-sm dark:border-black/40 ${colorPersonalizado ? "" : "bg-slate-700/85"}`}
                        style={{
                          backgroundColor: colorPersonalizado ? `${colorPersonalizado}cc` : undefined,
                          left: `${(block.start / DAY_MINUTES) * 100}%`,
                          width: `${Math.max(0.8, ((block.end - block.start) / DAY_MINUTES) * 100)}%`,
                        }}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Leyenda mínima: sin ella, los colores de la rejilla no se
              entienden en el detalle. */}
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5">
            {[...new Set(segments.map((segment) => segment.kind))].map((kind) => (
              <span
                key={kind}
                className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300"
              >
                <span className={`h-2.5 w-2.5 rounded-sm border ${TONOS[kind]}`} />
                {NOMBRES[kind]}
              </span>
            ))}
          </div>
        </div>

        {detalle && (
          <footer
            ref={detalleRef}
            className="border-t border-black/[.07] bg-slate-50 px-4 py-3 dark:border-white/[.08] dark:bg-white/[.03]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {detalle.kind === "activity"
                    ? "Actividad"
                    : NOMBRES[detalle.kind]}
                </p>
                <p className="truncate text-sm font-semibold">
                  {detalle.kind === "activity"
                    ? detailLabel(detalle.event)
                    : `${hm(detalle.start)} – ${hm(detalle.end)} · ${duracion(detalle.minutes)}`}
                </p>
                {detalle.kind !== "activity" && detalle.people?.length ? (
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Con {detalle.people.map((p) => p.username).join(", ")}
                    {detalle.place ? ` · ${detalle.place}` : ""}
                  </p>
                ) : null}
                {detalle.kind === "activity" && detalle.event?.startsAt ? (
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {hm(detalle.start)} – {hm(detalle.end)} ·{" "}
                    {duracion(detalle.end - detalle.start)}
                  </p>
                ) : null}
                {timeZoneLabel && (
                  <p className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <Globe2 size={13} aria-hidden="true" />
                    {timeZoneLabel}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 gap-2">
                {detalle.kind !== "activity" && onSelectMatch && (
                  <button
                    type="button"
                    onClick={() => onSelectMatch(detalle.key)}
                    className="rounded-full bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white dark:bg-white dark:text-slate-900"
                  >
                    Ver detalle
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetalle(null)}
                  className="rounded-full px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-black/[.05] dark:text-slate-300 dark:hover:bg-white/[.07]"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </footer>
        )}
      </div>
    </div>
  );
}

function detailLabel(event = {}) {
  if (event.legs?.length) {
    const origen = event.legs[0]?.originIata;
    const destino = event.legs[event.legs.length - 1]?.destinationIata;
    if (origen && destino) return `${origen}-${destino}`;
  }
  return event.label || event.flightNumber || "Actividad";
}

function duracion(minutos = 0) {
  const h = Math.floor(minutos / 60);
  const m = Math.round(minutos % 60);
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}
