import { useMemo, useState } from "react";
import {
  Briefcase,
  Building2,
  Car,
  Check,
  CircleAlert,
  GraduationCap,
  HelpCircle,
  MonitorPlay,
  Pencil,
  Plane,
  PlaneTakeoff,
  X,
} from "lucide-react";
import { getEventDisplayDate } from "../../lib/timeZone";
import {
  ambiguousRestLabels,
  countFreeDays,
  isWorkEvent,
  manualWorkEvent,
} from "../../lib/scheduleAnalysis";
import { WORK_CATEGORIES } from "../../data/workCategories";
import { Button } from "../../components/shared";

// Pantalla de "Días libres".
//
// Existe porque la definición de libre no la puede adivinar la app: cada
// aerolínea llama al descanso de una forma. Aquí se ve qué días cuentan y por
// qué, y se pregunta por las etiquetas que no sabemos clasificar.
//
// Dos ideas que sostienen la pantalla:
//   · Nunca se pregunta por algo que el importador ya resolvió (descanso,
//     formación, reserva o vuelo). Solo por lo que cayó en `duty` sin ser
//     reconocible, que es donde de verdad hay duda.
//   · Contestar es opcional. No contestar deja el día como trabajado, que es
//     el comportamiento conservador y el que había antes.

const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"];

function monthLabel(period) {
  return new Intl.DateTimeFormat("es-ES", { month: "long", year: "numeric" })
    .format(new Date(period.year, period.month - 1, 1))
    .replace(" de ", " ");
}

/**
 * Construye la rejilla del mes con el estado de cada día.
 *
 * @param {object[]} events eventos del mes
 * @param {{ month: number, year: number }} period
 * @param {(event: object) => object} dayOf
 * @param {Set<string>} restCodes
 */
function buildDays(events, period, dayOf, restCodes) {
  const total = new Date(period.year, period.month, 0).getDate();
  const porDia = new Map();

  events.forEach((event) => {
    const { day } = dayOf(event) || {};
    if (!day) return;
    if (!porDia.has(day)) porDia.set(day, []);
    porDia.get(day).push(event);
  });

  // El primer día de la semana del mes, con lunes = 0.
  const primerDia = new Date(period.year, period.month - 1, 1).getDay();
  const hueco = (primerDia + 6) % 7;

  const dias = [];
  for (let day = 1; day <= total; day += 1) {
    const delDia = porDia.get(day) || [];
    const trabajados = delDia.filter((event) => isWorkEvent(event, restCodes));
    const descansos = delDia.filter((event) => !isWorkEvent(event, restCodes));
    dias.push({
      day,
      free: trabajados.length === 0,
      worked: trabajados,
      rest: descansos,
    });
  }

  return { hueco, dias };
}

function DayCell({ info, onOpen }) {
  const { day, free, rest } = info;
  // El color cuenta lo que importa: verde si no se trabaja, gris si sí.
  // Un día con descanso explícito se marca con un punto, para distinguir
  // "la aerolínea me dio el día" de "no había nada".
  return (
    <button
      type="button"
      onClick={() => onOpen(info)}
      className={`relative flex aspect-square min-h-11 flex-col items-center justify-center rounded-[12px] border text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
        free
          ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300"
          : "border-black/[.06] bg-white text-slate-500 hover:bg-slate-50 dark:border-white/[.07] dark:bg-[#14171A] dark:text-slate-400"
      }`}
      aria-label={`Día ${day}: ${free ? "libre" : "trabajado"}`}
    >
      {day}
      {free && rest.length > 0 && (
        <span
          aria-hidden="true"
          className="absolute bottom-1.5 h-1 w-1 rounded-full bg-emerald-500"
        />
      )}
    </button>
  );
}

// Iconos del selector de categoría. Se resuelven aquí y no en el modelo para
// que `workCategories.js` siga valiendo fuera de React.
const CATEGORY_ICONS = {
  GraduationCap,
  Plane,
  Car,
  PlaneTakeoff,
  MonitorPlay,
  Building2,
};

const EMPTY_REST_CODES = new Set();

/**
 * Formulario para marcar un día libre como trabajado.
 *
 * Se elige la categoría, que es lo único obligatorio. La hora y la duración
 * llevan valores razonables puestos de antemano: lo normal es marcar el día y
 * seguir, no rellenar un formulario.
 */
function MarkWorkedForm({ day, timeZone, onCancel, onSave, saving, error }) {
  const [categoryType, setCategoryType] = useState(WORK_CATEGORIES[0].type);
  const [time, setTime] = useState("09:00");
  const [hours, setHours] = useState(String(WORK_CATEGORIES[0].hours ?? ""));
  const [desc, setDesc] = useState("");

  const category = WORK_CATEGORIES.find((item) => item.type === categoryType);

  const cambiarCategoria = (type) => {
    setCategoryType(type);
    const next = WORK_CATEGORIES.find((item) => item.type === type);
    // El vuelo no tiene duración fija: si no se sabe, se deja vacía.
    setHours(next?.hours ? String(next.hours) : "");
  };

  const guardar = () =>
    onSave(
      manualWorkEvent({
        date: day,
        categoryType,
        timeZone,
        time,
        // Un campo vacío o con basura no debe inventarse una duración.
        hours:
          hours === "" || !Number.isFinite(Number(hours))
            ? null
            : Number(hours),
        desc,
      }),
    );

  return (
    <div className="mt-4 rounded-[16px] border border-black/[.08] bg-slate-50/70 p-4 dark:border-white/[.09] dark:bg-white/[.03]">
      <h4 className="font-semibold">Marcar como trabajado</h4>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Se guardará como un evento en este día, así que dejará de contar como
        libre.
      </p>

      <fieldset className="mt-3">
        <legend className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          ¿Qué hiciste?
        </legend>
        <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {WORK_CATEGORIES.map((item) => {
            const Icon = CATEGORY_ICONS[item.icon] || Briefcase;
            const activa = item.type === categoryType;
            return (
              <button
                key={item.type}
                type="button"
                onClick={() => cambiarCategoria(item.type)}
                aria-pressed={activa}
                className={`flex min-h-11 items-center gap-1.5 rounded-[11px] border px-2 py-2 text-left text-xs font-semibold leading-tight transition ${
                  activa
                    ? "border-[#176BFF] bg-blue-50 text-[#176BFF] dark:bg-blue-950/40 dark:text-blue-200"
                    : "border-black/[.08] bg-white text-slate-600 hover:bg-slate-50 dark:border-white/[.09] dark:bg-[#14171A] dark:text-slate-300"
                }`}
              >
                <Icon size={15} className="shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          Comienzo
          <input
            type="time"
            value={time}
            onChange={(event) => setTime(event.target.value)}
            className="mt-1 min-h-11 w-full rounded-[10px] border border-black/[.1] bg-white px-3 text-sm dark:border-white/[.1] dark:bg-[#14171A]"
          />
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          Horas
          <input
            type="number"
            min="0"
            max="24"
            step="0.5"
            value={hours}
            onChange={(event) => setHours(event.target.value)}
            placeholder={categoryType === "flight" ? "Opcional" : ""}
            className="mt-1 min-h-11 w-full rounded-[10px] border border-black/[.1] bg-white px-3 text-sm dark:border-white/[.1] dark:bg-[#14171A]"
          />
        </label>
      </div>

      <label className="mt-3 block text-xs font-semibold text-slate-600 dark:text-slate-300">
        Detalle (opcional)
        <input
          value={desc}
          onChange={(event) => setDesc(event.target.value)}
          maxLength={80}
          placeholder="Por ejemplo, el número de vuelo"
          className="mt-1 min-h-11 w-full rounded-[10px] border border-black/[.1] bg-white px-3 text-sm dark:border-white/[.1] dark:bg-[#14171A]"
        />
      </label>

      {error && (
        <p className="mt-3 flex items-center gap-1.5 text-sm text-red-600 dark:text-red-400">
          <CircleAlert size={14} /> {error}
        </p>
      )}

      <div className="mt-4 flex gap-2">
        <Button disabled={saving} onClick={guardar}>
          <Check size={15} /> {saving ? "Guardando…" : "Marcar trabajado"}
        </Button>
        <Button variant="secondary" disabled={saving} onClick={onCancel}>
          Cancelar
        </Button>
      </div>
      <p className="mt-2 text-[11px] text-slate-400">
        {category?.label} · {time} {hours ? `· ${hours} h` : ""}
      </p>
    </div>
  );
}

export function FreeDaysView({
  schedule,
  schedulePeriod,
  timeZone,
  restCodes = EMPTY_REST_CODES,
  onToggleRestCode,
  onMarkWorked,
  onPeriodChange,
}) {
  const period = schedulePeriod;
  const [abierto, setAbierto] = useState(null);
  const [guardando, setGuardando] = useState("");
  const [error, setError] = useState("");
  const [manual, setManual] = useState("");
  const [marcando, setMarcando] = useState(null);
  const [guardandoTrabajo, setGuardandoTrabajo] = useState(false);
  const [errorTrabajo, setErrorTrabajo] = useState("");

  const dayOf = (event) => getEventDisplayDate(event, timeZone);

  const events = useMemo(() => {
    const todos = Object.values(schedule || {}).flat();
    return todos.filter((event) => {
      const date = dayOf(event);
      return date?.month === period.month && date?.year === period.year;
    });
    // dayOf depende de timeZone, que es estable en la práctica.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedule, period.month, period.year, timeZone]);

  const freeDays = countFreeDays(
    { todos: events },
    period,
    (event) => dayOf(event)?.day,
    restCodes,
  );
  const { hueco, dias } = buildDays(events, period, dayOf, restCodes);
  const pendientes = ambiguousRestLabels(events, restCodes);

  const contestar = async (label, esDescanso) => {
    setGuardando(label);
    setError("");
    try {
      await onToggleRestCode(label, esDescanso);
    } catch (toggleError) {
      setError(
        toggleError instanceof Error
          ? toggleError.message
          : "No se ha podido guardar.",
      );
    } finally {
      setGuardando("");
    }
  };

  const marcarManual = async () => {
    const label = manual.trim().toUpperCase();
    if (!label) return;
    await contestar(label, true);
    setManual("");
  };

  const guardarTrabajo = async (event) => {
    if (!onMarkWorked) return;
    setGuardandoTrabajo(true);
    setErrorTrabajo("");
    try {
      await onMarkWorked(event);
      setMarcando(null);
    } catch (saveError) {
      setErrorTrabajo(
        saveError instanceof Error
          ? saveError.message
          : "No se ha podido guardar.",
      );
    } finally {
      setGuardandoTrabajo(false);
    }
  };

  const abrirMarcado = (day) => {
    setMarcando(day);
    setErrorTrabajo("");
  };

  const detalle = abierto && dias.find((info) => info.day === abierto);

  return (
    <div className="mx-auto max-w-4xl px-4 pb-24 pt-5 sm:px-6 lg:px-8 lg:pb-8">
      <header className="flex flex-col gap-4 rounded-[20px] border border-black/[.06] bg-white p-4 dark:border-white/[.08] dark:bg-[#14171A] sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.16em] text-slate-400">
            Resumen mensual
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-[-0.04em] sm:text-3xl">
            Días libres
          </h1>
          <p className="mt-2 max-w-xl text-sm text-slate-600 dark:text-slate-300">
            <strong className="text-slate-900 dark:text-white">
              {freeDays}
            </strong>{" "}
            {freeDays === 1 ? "día libre" : "días libres"} de {dias.length}.
            Cuenta los días sin volar, cursos ni guardias; también incluye
            vacaciones y descansos.
          </p>
        </div>
        <div className="inline-flex w-fit items-center gap-1 self-start rounded-full border border-black/[.06] bg-slate-50 p-1 dark:border-white/[.08] dark:bg-white/[.04] sm:self-auto">
          <button
            type="button"
            onClick={() =>
              onPeriodChange?.({
                month: period.month === 1 ? 12 : period.month - 1,
                year: period.month === 1 ? period.year - 1 : period.year,
              })
            }
            className="grid h-9 w-9 place-items-center rounded-full hover:bg-white dark:hover:bg-white/[.08]"
            aria-label="Mes anterior"
          >
            ‹
          </button>
          <h2 className="min-w-[150px] text-center text-sm font-semibold capitalize sm:text-base">
            {monthLabel(period)}
          </h2>
          <button
            type="button"
            onClick={() =>
              onPeriodChange?.({
                month: period.month === 12 ? 1 : period.month + 1,
                year: period.month === 12 ? period.year + 1 : period.year,
              })
            }
            className="grid h-9 w-9 place-items-center rounded-full hover:bg-white dark:hover:bg-white/[.08]"
            aria-label="Mes siguiente"
          >
            ›
          </button>
        </div>
      </header>

      {/* Rejilla del mes */}
      <section
        aria-label={`Calendario de ${monthLabel(period)}`}
        className="mt-6 rounded-[20px] border border-black/[.06] bg-white p-4 dark:border-white/[.07] dark:bg-[#14171A]"
      >
        <div className="mb-2 grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {WEEKDAYS.map((dia) => (
            <span key={dia}>{dia}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: hueco }, (_, index) => (
            <span key={`hueco-${index}`} aria-hidden="true" />
          ))}
          {/* El detalle se identifica por número de día. Antes se pasaba el
              propio objeto del día y la comparación nunca casaba, así que el
              panel no llegaba a abrirse. */}
          {dias.map((info) => (
            <DayCell
              key={info.day}
              info={info}
              onOpen={() => setAbierto(info.day)}
            />
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-[4px] border border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/30" />
            Libre
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-[4px] border border-black/[.06] bg-white dark:border-white/[.07] dark:bg-[#14171A]" />
            Trabajado
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-1 w-1 rounded-full bg-emerald-500" />
            Con descanso de la aerolínea
          </span>
        </div>
      </section>

      {/* Detalle del día abierto */}
      {detalle && (
        <section className="mt-4 rounded-[20px] border border-black/[.06] bg-white p-5 dark:border-white/[.07] dark:bg-[#14171A]">
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-semibold">
              Día {detalle.day} · {detalle.free ? "libre" : "trabajado"}
            </h3>
            <button
              type="button"
              onClick={() => setAbierto(null)}
              aria-label="Cerrar detalle"
              className="grid h-8 w-8 place-items-center rounded-full text-slate-500 hover:bg-black/5 dark:hover:bg-white/[.07]"
            >
              <X size={16} />
            </button>
          </div>
          {detalle.worked.length === 0 && detalle.rest.length === 0 && (
            <p className="mt-2 text-sm text-slate-500">
              No hay nada programado.
            </p>
          )}
          {/* El sentido contrario: el importador lo da por libre y la persona
              trabajó. Se ofrece solo en días libres: en uno ya trabajado no hay
              nada que corregir. */}
          {detalle.free && onMarkWorked && marcando !== detalle.day && (
            <Button
              variant="secondary"
              className="mt-3"
              onClick={() => abrirMarcado(detalle.day)}
            >
              <Briefcase size={15} /> Marcar como trabajado
            </Button>
          )}
          {detalle.free && onMarkWorked && marcando === detalle.day && (
            <MarkWorkedForm
              day={{
                day: detalle.day,
                month: period.month,
                year: period.year,
              }}
              timeZone={timeZone}
              saving={guardandoTrabajo}
              error={errorTrabajo}
              onCancel={() => setMarcando(null)}
              onSave={guardarTrabajo}
            />
          )}
          <ul className="mt-3 space-y-1.5 text-sm">
            {[...detalle.worked, ...detalle.rest].map((event, index) => (
              <li
                key={`${event.label}-${index}`}
                className="flex items-center gap-2"
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${detalle.worked.includes(event) ? "bg-slate-400" : "bg-emerald-500"}`}
                  aria-hidden="true"
                />
                <span className="font-medium">
                  {event.label || "Sin etiqueta"}
                </span>
                {event.desc && (
                  <span className="text-slate-500">· {event.desc}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Preguntas: solo por lo que no sabemos clasificar */}
      {pendientes.length > 0 && (
        <section className="mt-6 rounded-[20px] border border-blue-200 bg-blue-50/60 p-5 dark:border-blue-900/40 dark:bg-blue-950/20">
          <h2 className="flex items-center gap-2 font-semibold">
            <HelpCircle
              size={18}
              className="text-blue-600 dark:text-blue-400"
            />
            ¿Alguna de estas etiquetas es descanso?
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            No las reconocemos como trabajo ni como descanso. Contéstame una vez
            y se aplicará a todos los meses.
          </p>
          <ul className="mt-4 space-y-2">
            {pendientes.map(({ label, days }) => (
              <li
                key={label}
                className="flex flex-wrap items-center gap-3 rounded-[14px] border border-black/[.06] bg-white px-4 py-3 dark:border-white/[.07] dark:bg-[#14171A]"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{label}</p>
                  <p className="text-xs text-slate-500">
                    {days} {days === 1 ? "día" : "días"} este mes
                  </p>
                </div>
                <Button
                  variant="secondary"
                  disabled={guardando === label}
                  onClick={() => contestar(label, true)}
                >
                  <Check size={15} /> Es descanso
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Etiquetas ya marcadas + alta manual */}
      <section className="mt-6 rounded-[20px] border border-black/[.06] bg-white p-5 dark:border-white/[.07] dark:bg-[#14171A]">
        <h2 className="font-semibold">Tus etiquetas de descanso</h2>
        <p className="mt-1 text-sm text-slate-500">
          Estas etiquetas cuentan siempre como día libre, aunque el importador
          las interpretara como trabajo.
        </p>

        {restCodes.size === 0 ? (
          <p className="mt-3 text-sm text-slate-500">
            Todavía no has marcado ninguna.
          </p>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-2">
            {[...restCodes].sort().map((label) => (
              <li key={label}>
                <button
                  type="button"
                  onClick={() => contestar(label, false)}
                  disabled={guardando === label}
                  className="flex items-center gap-2 rounded-full border border-black/10 bg-slate-50 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-white/10 dark:bg-white/[.06] dark:text-slate-200 dark:hover:bg-white/[.1]"
                  aria-label={`Quitar ${label} de descansos`}
                >
                  {label}
                  <X size={13} className="text-slate-400" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 flex gap-2">
          <input
            value={manual}
            onChange={(event) => setManual(event.target.value.toUpperCase())}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                marcarManual();
              }
            }}
            placeholder="Añadir una etiqueta, p. ej. FESTIVO"
            maxLength={60}
            className="min-h-11 flex-1 rounded-[12px] border border-black/10 bg-transparent px-3 text-sm dark:border-white/10"
            aria-label="Etiqueta de descanso"
          />
          <Button
            disabled={!manual.trim() || Boolean(guardando)}
            onClick={marcarManual}
          >
            <Pencil size={15} /> Añadir
          </Button>
        </div>

        {error && (
          <p className="mt-3 flex items-center gap-1.5 text-sm text-red-600 dark:text-red-400">
            <CircleAlert size={14} /> {error}
          </p>
        )}
      </section>
    </div>
  );
}
