import { useMemo, useState } from "react";

import { buildMonthSegments, dayKeyOf } from "../../lib/matchCalendar";
import { MatchDayCell } from "./matchCalendar";
import { DayTimeline } from "./dayTimeline";

/* Las coincidencias, en la rejilla del mes.
 *
 * Sustituye a la lista de tarjetas: el mes es el sitio donde se busca «cuándo
 * nos vemos», y una lista obliga a traducir fechas a huecos mentales. Aquí
 * cada día enseña su barra —ancho = cuánto dura, opacidad = cuánta gente,
 * color = de qué es— y al tocarlo se abre el día con las horas y con quién.
 *
 * Comparte la rejilla con el calendario de actividades a propósito: es el
 * mismo mes, el mismo gesto y el mismo sitio de la pantalla.
 */

const DIAS_SEMANA = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const DIAS_SEMANA_CORTO = ["L", "M", "X", "J", "V", "S", "D"];

/** Los días de la rejilla, incluidos los del mes anterior y el siguiente. */
function diasDeLaRejilla(year, month) {
  const primero = new Date(year, month - 1, 1);
  // Lunes = 0, domingo = 6.
  const huecoInicial = (primero.getDay() + 6) % 7;
  const diasDelMes = new Date(year, month, 0).getDate();
  const casillas = Math.ceil((huecoInicial + diasDelMes) / 7) * 7;

  return Array.from({ length: casillas }, (_, indice) => {
    const fecha = new Date(year, month - 1, indice - huecoInicial + 1);
    return {
      day: fecha.getDate(),
      month: fecha.getMonth() + 1,
      year: fecha.getFullYear(),
      delMes:
        fecha.getMonth() + 1 === month && fecha.getFullYear() === year,
    };
  });
}

export function CoincidenciasDelMes({
  groups = [],
  users = [],
  colorFor,
  timeZone,
  year,
  month,
  monthLabel,
  loading = false,
  onPeriodChange,
}) {
  const [diaAbierto, setDiaAbierto] = useState(null);

  const segmentsByDay = useMemo(
    () => buildMonthSegments(groups, { peopleCount: users.length, timeZone }),
    [groups, users.length, timeZone],
  );

  const dias = useMemo(() => diasDeLaRejilla(year, month), [year, month]);

  const hoy = useMemo(() => {
    const partes = new Intl.DateTimeFormat("en-CA", { timeZone }).format(
      new Date(),
    );
    const [a, m, d] = partes.split("-").map(Number);
    return { year: a, month: m, day: d };
  }, [timeZone]);

  const diaCompleto = diaAbierto
    ? `${diaAbierto.day} de ${new Intl.DateTimeFormat("es-ES", {
        month: "long",
      }).format(new Date(diaAbierto.year, diaAbierto.month - 1, diaAbierto.day))}`
    : "";

  if (loading) {
    return (
      <div
        className="mt-5 animate-pulse rounded-2xl border border-black/[.05] p-6 dark:border-white/[.08]"
        aria-busy="true"
        aria-label="Cargando coincidencias"
      >
        <div className="h-4 w-1/3 rounded bg-slate-200 dark:bg-white/[.1]" />
        <div className="mt-4 grid grid-cols-7 gap-1">
          {Array.from({ length: 35 }, (_, indice) => (
            <div
              key={indice}
              className="h-16 rounded bg-slate-100 dark:bg-white/[.05]"
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold capitalize">{monthLabel}</p>
        {onPeriodChange && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const anterior = new Date(year, month - 2, 1);
                onPeriodChange({
                  month: anterior.getMonth() + 1,
                  year: anterior.getFullYear(),
                });
              }}
              className="grid h-8 w-8 place-items-center rounded-full text-slate-600 hover:bg-black/5 dark:text-slate-300 dark:hover:bg-white/[.07]"
              aria-label="Mes anterior"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => {
                const siguiente = new Date(year, month, 1);
                onPeriodChange({
                  month: siguiente.getMonth() + 1,
                  year: siguiente.getFullYear(),
                });
              }}
              className="grid h-8 w-8 place-items-center rounded-full text-slate-600 hover:bg-black/5 dark:text-slate-300 dark:hover:bg-white/[.07]"
              aria-label="Mes siguiente"
            >
              ›
            </button>
          </div>
        )}
      </div>

      {groups.length === 0 ? (
        <p className="mt-3 rounded-xl bg-slate-50 px-4 py-8 text-center text-sm text-slate-500 dark:bg-white/[.04] dark:text-slate-400">
          No hemos encontrado coincidencias en {monthLabel}.
          <br />
          Prueba con otro mes o con otras amistades.
        </p>
      ) : (
        <div className="mt-3 overflow-hidden rounded-2xl border border-black/[.07] dark:border-white/[.08]">
          <div className="grid grid-cols-7 border-b border-black/[.06] bg-white dark:border-white/[.07] dark:bg-[#14171A]">
            {DIAS_SEMANA.map((dia, indice) => (
              <div
                key={dia}
                className={`py-2 text-center text-[11px] font-semibold ${
                  indice > 4 ? "text-slate-400" : "text-slate-500"
                }`}
              >
                <span className="sm:hidden">{DIAS_SEMANA_CORTO[indice]}</span>
                <span className="hidden sm:inline">{dia}</span>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 bg-white dark:bg-[#14171A]">
            {dias.map((dia, indice) => (
              <MatchDayCell
                key={`${dia.year}-${dia.month}-${dia.day}`}
                date={dia}
                index={indice}
                isToday={
                  dia.day === hoy.day &&
                  dia.month === hoy.month &&
                  dia.year === hoy.year
                }
                isPast={
                  Date.UTC(dia.year, dia.month - 1, dia.day) <
                  Date.UTC(hoy.year, hoy.month - 1, hoy.day)
                }
                isOutsideMonth={!dia.delMes}
                isLastRow={indice >= dias.length - 7}
                segments={segmentsByDay.get(dayKeyOf(dia.year, dia.month, dia.day)) || []}
                onSelect={setDiaAbierto}
              />
            ))}
          </div>
        </div>
      )}

      {diaAbierto && (
        <DayTimeline
          year={diaAbierto.year}
          month={diaAbierto.month}
          day={diaAbierto.day}
          users={users}
          groups={groups}
          timeZone={timeZone}
          colorFor={colorFor}
          onClose={() => setDiaAbierto(null)}
        />
      )}

      <p className="sr-only" aria-live="polite">
        {diaAbierto ? `Detalle de ${diaCompleto}` : ""}
      </p>
    </div>
  );
}
