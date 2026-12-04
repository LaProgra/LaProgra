import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  Globe2,
  Pencil,
  Plus,
  Settings,
  X,
} from "lucide-react";
import airlinesCsv from "../../../airlines.csv?raw";
import { activityStyles } from "../../data/activityStyles";
import {
  formatTimeForPreference,
  describeTimeZone,
  describeTimeZonePreference,
  getDayOffsetForPreference,
  getEventDestinationTimeZone,
  getEventOriginTimeZone,
  getZoneForDisplay,
  isLocalMode,
} from "../../lib/displayTime";
import { getAirportTimeZone } from "../../lib/airports";
import { ProfileMenuMark } from "../../components/shared";
import {
  getEventDayIndicator,
  getDateInTimeZone,
  formatEventTimeRange,
  formatFirmaTime,
  getEventDisplayDate,
  zonedDateTimeToUtc,
} from "../../lib/timeZone";

function toDateInput(date) {
  return `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
}

function ManualEventModal({ theme, timeZone, onClose, onSave }) {
  const now = getDateInTimeZone(timeZone);
  const [form, setForm] = useState({
    title: "", description: "", startDate: toDateInput(now), startTime: "09:00", timeZone,
    endDate: toDateInput(now), endTime: "10:00", visibility: "private",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    if (!form.title.trim()) return setError("Escribe un título.");
    const start = new Date(`${form.startDate}T${form.startTime}`);
    const end = new Date(`${form.endDate}T${form.endTime}`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      return setError("La finalización debe ser posterior al comienzo.");
    }
    setSaving(true); setError("");
    try {
      const [sy, sm, sd] = form.startDate.split("-").map(Number);
      const startsAt = zonedDateTimeToUtc({ year: sy, month: sm, day: sd }, form.startTime, form.timeZone);
      const [ey, em, ed] = form.endDate.split("-").map(Number);
      const endsAt = zonedDateTimeToUtc({ year: ey, month: em, day: ed }, form.endTime, form.timeZone);
      await onSave({ label: form.title.trim(), desc: form.description.trim(), startsAt, endsAt, type: "manual", source: "manual", visibility: form.visibility, day: getDateInTimeZone(form.timeZone, startsAt).day, month: getDateInTimeZone(form.timeZone, startsAt).month, year: getDateInTimeZone(form.timeZone, startsAt).year });
      onClose();
    } catch (saveError) { setError(saveError.message || "No se pudo guardar el evento."); }
    finally { setSaving(false); }
  };
  const field = "mt-1 w-full rounded-[10px] border border-black/[.1] bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-white/[.1] dark:bg-white/[.06]";
  return <>
    <button aria-label="Cerrar nuevo evento" onClick={onClose} className="fixed inset-0 z-50 bg-black/25 backdrop-blur-[2px]" />
    <form onSubmit={submit} className="fixed inset-x-3 bottom-3 z-[51] max-h-[calc(100vh-24px)] overflow-y-auto rounded-[22px] bg-white p-5 shadow-2xl dark:bg-[#181B20] sm:inset-x-auto sm:left-1/2 sm:top-1/2 sm:bottom-auto sm:w-[480px] sm:-translate-x-1/2 sm:-translate-y-1/2">
      <div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-semibold">Nuevo evento</h2><button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full bg-slate-100 dark:bg-white/[.08]"><X size={18} /></button></div>
      <label className="block text-xs font-semibold">Título<input autoFocus value={form.title} onChange={set("title")} className={field} /></label>
      <label className="mt-3 block text-xs font-semibold">Descripción<textarea value={form.description} onChange={set("description")} rows={2} className={field} /></label>
      <div className="mt-3 grid grid-cols-2 gap-2"><label className="text-xs font-semibold">Comienzo<input type="date" value={form.startDate} onChange={set("startDate")} className={field} /><input type="time" value={form.startTime} onChange={set("startTime")} className={field} /></label><label className="text-xs font-semibold">Finalización<input type="date" value={form.endDate} onChange={set("endDate")} className={field} /><input type="time" value={form.endTime} onChange={set("endTime")} className={field} /></label></div>
      <label className="mt-3 block text-xs font-semibold">Uso horario<select value={form.timeZone} onChange={set("timeZone")} className={field}><option value={timeZone}>{timeZone} (actual)</option><option value="UTC">UTC</option><option value={Intl.DateTimeFormat().resolvedOptions().timeZone}>{Intl.DateTimeFormat().resolvedOptions().timeZone}</option></select></label>
      <fieldset className="mt-4"><legend className="text-xs font-semibold">Visibilidad</legend><div className="mt-2 grid grid-cols-3 gap-2">{[["private", "Oculto"], ["friends", "Solo amigos"], ["public", "Visible"]].map(([value, label]) => <label key={value} className={`cursor-pointer rounded-[10px] border px-2 py-2 text-center text-xs font-semibold ${form.visibility === value ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-200" : "border-black/[.1] dark:border-white/[.1]"}`}><input type="radio" name="visibility" value={value} checked={form.visibility === value} onChange={set("visibility")} className="sr-only" />{label}</label>)}</div></fieldset>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}<button disabled={saving} className="mt-5 min-h-11 w-full rounded-[12px] bg-[#176BFF] font-semibold text-white disabled:opacity-60">{saving ? "Guardando…" : "Crear evento"}</button>
    </form>
  </>;
}

/**
 * En modo local, de qué sitio es cada hora del evento.
 *
 * "18:05 - 19:25" en hora local es ambiguo si el vuelo cruza zonas: el lector
 * necesita saber que el comienzo es de Madrid y la llegada de Bruselas.
 *
 * @param {object} event
 * @param {string} preference
 * @param {string} displayTimeZone
 * @returns {string}
 */
function describeSelectedMoments(event, preference, displayTimeZone) {
  if (!isLocalMode(preference)) return "";
  const origen = getEventOriginTimeZone(event);
  const destino = getEventDestinationTimeZone(event);
  if (!origen || !destino) {
    return "Algún aeropuerto no está en la tabla: se usa la hora de la base.";
  }
  const nombreOrigen = describeTimeZone(origen);
  const nombreDestino = describeTimeZone(destino);
  if (nombreOrigen === nombreDestino) return nombreOrigen;
  return `Sale de ${nombreOrigen} · llega a ${nombreDestino}`;
}

function parseCsvRows(text) {
  return text
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(",").map((cell) => cell.trim()));
}

const airlineNameByIata = new Map(
  parseCsvRows(airlinesCsv)
    .slice(1)
    .map(([iata, , name]) => [iata.trim().toUpperCase(), name || ""]),
);

function getAirlineNameFromFlightNumber(flightNumber) {
  const prefix = (flightNumber || "").trim().slice(0, 2).toUpperCase();
  // En las programaciones de Iberia, VSxxx identifica un evento situado.
  // No debemos presentar el código como un vuelo operado por Virgin Atlantic.
  if (prefix === "VS") return "";
  return airlineNameByIata.get(prefix) || "";
}

export function Slab({
  event,
  theme,
  onClick,
  compact = false,
  showTime = false,
  timeZone,
  timeZonePreference = "base",
}) {
  // Un tipo desconocido no debe romper el calendario: se pinta como manual.
  const s =
    activityStyles[event.situated ? "situated" : event.type] ||
    activityStyles.manual;
  const slabStyle = event.calendarColor
    ? event.calendarColor[theme === "dark" ? "dark" : "light"]
    : theme === "dark" ? s.dark : s.light;
  // En modo local cada extremo se lee en su aeropuerto, y el "+1D" tiene que
  // salir de las fechas en esas zonas, no de la de la vista.
  const dayIndicator = isLocalMode(timeZonePreference)
    ? getDayOffsetForPreference(event, timeZonePreference, timeZone)
    : getEventDayIndicator(event, timeZone);
  const rango = isLocalMode(timeZonePreference)
    ? `${
        event.startsAt
          ? formatTimeForPreference(event.startsAt, timeZonePreference, timeZone, event, "salida")
          : ""
      }${
        event.endsAt
          ? ` - ${formatTimeForPreference(event.endsAt, timeZonePreference, timeZone, event, "llegada")}`
          : ""
      }`
    : formatEventTimeRange(event, timeZone);
  const showsTime = !compact || showTime;
  return (
    <button
      onClick={onClick}
      className={`slab flex w-full flex-col justify-center overflow-hidden rounded-[8px] border px-0.5 py-1 text-center transition hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${showsTime ? "min-h-[36px]" : "min-h-[22px]"} ${slabStyle}`}
    >
      <div className="slab__label whitespace-nowrap font-extrabold leading-tight tracking-wide">
        {event.situated ? `[${event.label}]` : event.label}
      </div>
      {showsTime && (
        <div className="slab__time mt-0.5 whitespace-nowrap font-medium opacity-75">
          {rango}
          {dayIndicator && (
            <sup className="slab__day-indicator ml-0.5 font-bold leading-none">
              {dayIndicator}
            </sup>
          )}
        </div>
      )}
    </button>
  );
}

function CalendarDay({
  date,
  dayRef,
  index,
  isToday,
  isPast,
  isLastRow,
  events,
  theme,
  showSlabTimes,
  timeZone,
  timeZonePreference,
  onSelect,
}) {
  const day = date?.day;
  const isOutsideMonth =
    date && (date.month !== date.visibleMonth || date.year !== date.visibleYear);
  return (
    <div
      ref={dayRef}
      className={`relative min-h-[82px] border-b border-r border-black/[.055] p-1 dark:border-white/[.06] sm:min-h-[116px] sm:p-1.5 lg:min-h-[132px] ${index % 7 === 6 ? "border-r-0" : ""} ${isLastRow ? "border-b-0" : ""} ${isToday ? "bg-blue-50/40 dark:bg-blue-950/10" : ""}`}
    >
      {date && (
        <>
          <div
            className={`mb-1 flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold sm:text-xs ${isToday ? "bg-[#176BFF] text-white" : isOutsideMonth ? "text-slate-400 dark:text-slate-600" : "text-slate-600 dark:text-slate-300"}`}
          >
            {day}
          </div>
          <div className="space-y-1">
            {events.map((event, eventIndex) => (
              <Slab
                key={eventIndex}
                event={event}
                theme={theme}
                compact
                showTime={showSlabTimes}
                timeZone={timeZone}
                timeZonePreference={timeZonePreference}
                onClick={() => onSelect({ ...event, day, month: date.month, year: date.year })}
              />
            ))}
          </div>
          {isPast && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-10 bg-black/[.1] dark:bg-black/[.32]"
            />
          )}
        </>
      )}
    </div>
  );
}

export function CalendarView({
  theme,
  schedule,
  profile,
  showSlabTimes = false,
  showRestDayEvents = false,
  timeZone,
  timeZonePreference,
  onToggleSlabTimes,
  onOpenSettings,
  onOpenSummary,
  onPeriodChange,
  onLogout,
  onAddManualEvent,
  includeManualEventsInPdf = true,
  readOnly = false,
}) {
  const [view, setView] = useState("mes");
  const [selected, setSelected] = useState(null);

  const [showManualModal, setShowManualModal] = useState(false);
  const monthScrollRef = useRef(null);
  const monthTodayRef = useRef(null);
  const agendaTodayRef = useRef(null);
  const agendaDayRefs = useRef(new Map());
  const agendaHeaderRef = useRef(null);
  const hasMountedRef = useRef(false);

  const selectedAirlineName = getAirlineNameFromFlightNumber(selected?.flightNumber);
  // La preferencia llega como prop; el perfil es el respaldo para las pantallas
  // que monten el calendario sin pasarla (la vista pública, por ejemplo).
  const preferencia = timeZonePreference || profile?.displayTimeZone || "base";
  const zoneLabel = describeTimeZonePreference(preferencia, {
    baseIata: profile?.base,
    baseTimeZone: getAirportTimeZone(profile?.base),
    displayTimeZone: timeZone,
  });
  const scheduleEvents = schedule.events || schedule;
  const today = getDateInTimeZone(timeZone);
  const currentPeriod = { month: today.month, year: today.year };
  const schedulePeriod = schedule.period || currentPeriod;
  useEffect(() => {
    if (view !== "mes" || schedulePeriod.month !== today.month || schedulePeriod.year !== today.year) return;
    requestAnimationFrame(() => {
      const container = monthScrollRef.current;
      const todayElement = monthTodayRef.current;
      if (!container || !todayElement) return;
      const containerRect = container.getBoundingClientRect();
      const elementRect = todayElement.getBoundingClientRect();
      container.scrollTop += elementRect.top - containerRect.top;
    });
  }, [view, schedulePeriod.month, schedulePeriod.year, today.day, today.month, today.year]);

  useEffect(() => {
    if (view !== "agenda") return;
    requestAnimationFrame(() => {
      const todayElement = agendaTodayRef.current;
      if (!todayElement) return;
      todayElement.scrollIntoView({ behavior: "auto", block: "start" });
      const headerHeight = agendaHeaderRef.current?.getBoundingClientRect().height || 0;
      window.scrollBy(0, -(headerHeight + 8));
    });
  }, [view]);

  const monthDate = new Date(schedulePeriod.year, schedulePeriod.month - 1, 1);
  const monthLabel = new Intl.DateTimeFormat("es-ES", {
    month: "long",
    year: "numeric",
  })
    .format(monthDate)
    .replace(" de ", " ");
  const monthShortLabel = new Intl.DateTimeFormat("es-ES", { month: "short" })
    .format(monthDate)
    .replace(".", "")
    .toUpperCase();
  const firstWeekday = (monthDate.getDay() + 6) % 7;
  const daysInMonth = new Date(
    schedulePeriod.year,
    schedulePeriod.month,
    0,
  ).getDate();
  const gridLength = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
  const monthDays = Array.from({ length: gridLength }, (_, index) => {
    const gridDate = new Date(
      schedulePeriod.year,
      schedulePeriod.month - 1,
      index - firstWeekday + 1,
    );
    return {
      day: gridDate.getDate(),
      month: gridDate.getMonth() + 1,
      year: gridDate.getFullYear(),
      visibleMonth: schedulePeriod.month,
      visibleYear: schedulePeriod.year,
    };
  });
  const weekdays = ["L", "M", "X", "J", "V", "S", "D"];
  const fullWeekdays = ["Lun", "Mar", "Mie", "Jue", "Vie", "Sáb", "Dom"];
  const moveMonth = (offset) => {
    const nextMonth = new Date(
      schedulePeriod.year,
      schedulePeriod.month - 1 + offset,
      1,
    );
    onPeriodChange({
      month: nextMonth.getMonth() + 1,
      year: nextMonth.getFullYear(),
    });
  };
  const eventsByVisibleDay = Object.entries(scheduleEvents).reduce(
    (eventsByDay, [sourceDay, dayEvents]) => {
      dayEvents.forEach((event) => {
        if (!showRestDayEvents && event.type === "rest") return;
        const datedEvent = {
          ...event,
          day: event.day || Number(sourceDay),
          month: event.month || schedulePeriod.month,
          year: event.year || schedulePeriod.year,
        };
        const eventDate = getEventDisplayDate(datedEvent, timeZone);
        const eventKey = `${eventDate.year}-${eventDate.month}-${eventDate.day}`;
        if (!eventsByDay[eventKey]) eventsByDay[eventKey] = [];
        eventsByDay[eventKey].push(datedEvent);
      });
      return eventsByDay;
    },
    {},
  );
  Object.values(eventsByVisibleDay).forEach((dayEvents) => {
    dayEvents.sort((left, right) => {
      const leftTime = Date.parse(left.startsAt || left.firmaAt || "") || 0;
      const rightTime = Date.parse(right.startsAt || right.firmaAt || "") || 0;
      return leftTime - rightTime;
    });
  });
  const todayKey = `${today.year}-${today.month}-${today.day}`;
  const agendaDays = Array.from(
    new Set(Object.keys(eventsByVisibleDay)),
  )
    .map((dateKey) => {
      const [year, month, day] = dateKey.split("-").map(Number);
      return { dateKey, year, month, day, events: eventsByVisibleDay[dateKey] || [] };
    })
    .sort((left, right) => Date.UTC(left.year, left.month - 1, left.day) - Date.UTC(right.year, right.month - 1, right.day));

  const agendaTodayIndex = agendaDays.findIndex((entry) => entry.dateKey === todayKey);
  const agendaScrollTargetKey = agendaTodayIndex >= 0
    ? todayKey
    : agendaDays
      .filter((entry) => Date.UTC(entry.year, entry.month - 1, entry.day) < Date.UTC(today.year, today.month - 1, today.day))
      .at(-1)?.dateKey || agendaDays[0]?.dateKey;

  useEffect(() => {
    if (view !== "agenda") return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((left, right) => left.boundingClientRect.top - right.boundingClientRect.top)[0];
        if (!visible) return;
        const dateKey = visible.target.dataset.agendaDate;
        const [year, month] = dateKey.split("-").map(Number);
        if (schedulePeriod.year !== year || schedulePeriod.month !== month) onPeriodChange({ year, month });
      },
      { rootMargin: "-118px 0px -65% 0px", threshold: 0 },
    );
    agendaDayRefs.current.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [view, agendaDays.length, agendaScrollTargetKey]);
  // jsPDF solo hace falta al descargar el PDF: se carga en ese momento.
  const downloadVisibleCalendar = async () => {
    const { downloadCalendarPdf } = await import("../../lib/calendarPdf");
    return downloadCalendarPdf({
      username: profile?.username,
      month: schedulePeriod.month,
      year: schedulePeriod.year,
      timeZone,
      monthDays,
      eventsByVisibleDay,
      includeManualEventsInPdf,
    });
  };

  useEffect(() => {
    const create = () => !readOnly && setShowManualModal(true);
    const download = () => downloadVisibleCalendar();
    const toggleTimes = () => onToggleSlabTimes?.();
    window.addEventListener("calendar:create", create);
    window.addEventListener("calendar:download", download);
    window.addEventListener("calendar:toggle-times", toggleTimes);
    return () => {
      window.removeEventListener("calendar:create", create);
      window.removeEventListener("calendar:download", download);
      window.removeEventListener("calendar:toggle-times", toggleTimes);
    };
  });

  return (
    <div className={`${view === "mes" ? "flex h-[100dvh] flex-col overflow-hidden" : ""} mx-auto max-w-[1500px] px-3 pb-24 pt-3 sm:px-5 lg:px-7 lg:pb-8 lg:pt-5`}>
      <div ref={view === "agenda" ? agendaHeaderRef : undefined} className={`${view === "mes" ? "shrink-0" : ""} ${view === "agenda" ? "sticky top-0 z-20 -mx-3 bg-[#F5F6F8] px-3 pb-2 pt-3 dark:bg-[#090B10] sm:-mx-5 sm:px-5 lg:-mx-7 lg:px-7" : ""}`}>
        {/* Con Horarios activado, las horas del calendario ya no son todas de
            la misma zona si se está en modo Local. Antes no había forma de
            saberlo en pantalla; este aviso lo deja claro y se queda pegado
            arriba mientras se hace scroll. */}
        {showSlabTimes && (
          <div
            className={`mt-2 flex items-center gap-2 rounded-[12px] border px-3 py-1.5 text-xs ${
              isLocalMode(preferencia)
                ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200"
                : "border-black/[.06] bg-white text-slate-600 dark:border-white/[.08] dark:bg-[#14171A] dark:text-slate-300"
            }`}
            role="status"
          >
            <Globe2 size={14} className="shrink-0" />
            <span className="min-w-0 truncate">
              Horas en{" "}
              <strong className="font-semibold">
                {isLocalMode(preferencia)
                  ? "hora local de cada aeropuerto"
                  : zoneLabel.title}
              </strong>
              {!isLocalMode(preferencia) && ` · ${zoneLabel.detail}`}
            </span>
          </div>
        )}
        <div className="mt-5 flex flex-wrap items-end justify-between gap-3 sm:mt-7">
          <div>
            <div className="flex items-center gap-0">
              <button
                onClick={() => moveMonth(-1)}
                className="grid h-9 w-9 place-items-center rounded-full hover:bg-black/5 dark:hover:bg-white/[.07]"
                aria-label="Mes anterior"
              >
                <ChevronLeft size={19} />
              </button>
              <h2 className="min-w-0 px-1 text-center text-xl font-semibold capitalize tracking-[-0.025em] sm:text-2xl">
                {monthLabel}
              </h2>
              <button
                onClick={() => moveMonth(1)}
                className="grid h-9 w-9 place-items-center rounded-full hover:bg-black/5 dark:hover:bg-white/[.07]"
                aria-label="Mes siguiente"
              >
                <ChevronRight size={19} />
              </button>
            </div>
          </div>
          <div className="flex rounded-[12px] bg-slate-200/70 p-1 dark:bg-white/[.07]">
            {["mes", "agenda"].map((value) => (
              <button
                key={value}
                onClick={() => setView(value)}
                className={`min-h-8 rounded-[9px] px-3 text-xs font-semibold capitalize transition ${view === value ? "bg-white text-slate-950 shadow-sm dark:bg-white/15 dark:text-white" : "text-slate-500"}`}
              >
                {value}
              </button>
            ))}
          </div>
        </div>
      </div>
      {view === "mes" ? (
        <motion.section
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="mt-4 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[18px] border border-black/[.07] bg-white shadow-sm dark:border-white/[.08] dark:bg-[#14171A] sm:rounded-[22px]"
        >
          <div className="grid grid-cols-7 border-b border-black/[.06] dark:border-white/[.07]">
            {weekdays.map((day, index) => (
              <div
                key={day}
                className={`py-2.5 text-center text-[11px] font-semibold ${index > 4 ? "text-slate-400" : "text-slate-500"}`}
              >
                <span className="sm:hidden">{day}</span>
                <span className="hidden sm:inline">{fullWeekdays[index]}</span>
              </div>
            ))}
          </div>
          <div ref={monthScrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="grid grid-cols-7">
              {monthDays.map((day, index) => (
                <CalendarDay
                  key={index}
                  dayRef={
                    day.day === today.day &&
                      day.month === today.month &&
                      day.year === today.year
                      ? monthTodayRef
                      : undefined
                  }
                  date={day}
                  index={index}
                  isToday={
                    day.day === today.day &&
                    day.month === today.month &&
                    day.year === today.year
                  }
                  isPast={
                    Date.UTC(day.year, day.month - 1, day.day) <
                    Date.UTC(today.year, today.month - 1, today.day)
                  }
                  isLastRow={index >= monthDays.length - 7}
                  events={eventsByVisibleDay[`${day.year}-${day.month}-${day.day}`] || []}
                  theme={theme}
                  showSlabTimes={showSlabTimes}
                  timeZone={timeZone}
                  timeZonePreference={preferencia}
                  onSelect={setSelected}
                />
              ))}
            </div>
          </div>
        </motion.section>
      ) : (
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-4 space-y-2"
        >
          {agendaDays.map(({ dateKey, year, month, day, events: visibleEvents }) => {
            const agendaMonthLabel = new Intl.DateTimeFormat("es-ES", { month: "short" })
              .format(new Date(year, month - 1, day))
              .replace(".", "")
              .toUpperCase();
            return (
              <div
                key={dateKey}
                ref={(element) => {
                  if (element) agendaDayRefs.current.set(dateKey, element);
                  else agendaDayRefs.current.delete(dateKey);
                  if (dateKey === agendaScrollTargetKey) agendaTodayRef.current = element;
                }}
                data-agenda-date={dateKey}
                className="flex gap-3 rounded-[16px] border border-black/[.06] bg-white p-3 dark:border-white/[.07] dark:bg-[#14171A]"
              >
                <div className="w-10 shrink-0 text-center">
                  <span className="block text-[10px] font-semibold uppercase text-slate-400">
                    {agendaMonthLabel}
                  </span>
                  <span className="text-xl font-semibold">{day}</span>
                </div>
                <div className="flex-1 space-y-2">
                  {visibleEvents.length ? visibleEvents.map((event, index) => (
                    <Slab
                      key={index}
                      event={event}
                      theme={theme}
                      compact
                      showTime={showSlabTimes}
                      timeZone={timeZone}
                      timeZonePreference={preferencia}
                      onClick={() => setSelected({ ...event, day })}
                    />
                  )) : <p className="py-1 text-sm text-slate-400">Sin eventos</p>}
                </div>
              </div>
            );
          })}
        </motion.section>
      )}
      {selected && (
        <>
          <motion.button
            aria-label="Cerrar detalle"
            onClick={() => setSelected(null)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 bg-black/20 backdrop-blur-[2px]"
          />
          <motion.aside
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 28, stiffness: 300 }}
            className="fixed inset-x-0 bottom-0 z-50 rounded-t-[28px] bg-white p-5 pb-[max(24px,env(safe-area-inset-bottom))] shadow-2xl dark:bg-[#181B20] sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-[380px] sm:rounded-[24px]"
          >
            <div className="mx-auto mb-5 h-1 w-10 rounded-full bg-slate-200 dark:bg-white/15 sm:hidden" />
            <div className="flex items-start justify-between">
              <div>
                <div className="flex flex-wrap gap-2">
                  {!selected.flightNumber?.includes("TAXI") && (
                    <div
                      className={`inline-flex rounded-lg px-2 py-1 text-xs font-bold ${theme === "dark" ? (activityStyles[selected.type] || activityStyles.manual).dark : (activityStyles[selected.type] || activityStyles.manual).light}`}
                    >
                      {selected.flightNumber || selected.label}
                    </div>
                  )}
                  {selected.situated && (
                    <div className="inline-flex rounded-lg bg-slate-100 px-2 py-1 text-xs font-bold text-slate-700 dark:bg-white/[.1] dark:text-slate-200">
                      Situado
                    </div>

                  )}
                  {selected.situated &&
                    selectedAirlineName &&
                    !selected.flightNumber?.includes("TAXI") && (
                      <div className="inline-flex rounded-lg bg-slate-100 px-2 py-1 text-xs font-bold text-slate-700 dark:bg-white/[.1] dark:text-slate-200">
                        {selectedAirlineName}
                      </div>
                    )}
                  {(selected.flightNumber?.startsWith("GRD") || selected.flightNumber?.includes("TAXI")) && (
                    <div className="inline-flex rounded-lg bg-slate-100 px-2 py-1 text-xs font-bold text-slate-700 dark:bg-white/[.1] dark:text-slate-200">
                      Por carretera
                    </div>
                  )}
                  {selected.flightNumber?.endsWith("P") && (
                    <div className="inline-flex rounded-lg bg-slate-100 px-2 py-1 text-xs font-bold text-slate-700 dark:bg-white/[.1] dark:text-slate-200">
                      En vacío
                    </div>
                  )}
                </div>
                {(selected.desc || selected.description) && (
                  <h3 className="mt-3 text-2xl font-semibold tracking-[-0.03em]">
                    {selected.desc || selected.description}
                  </h3>
                )}
              </div>
              <button
                onClick={() => setSelected(null)}
                className="grid h-9 w-9 place-items-center rounded-full bg-slate-100 dark:bg-white/[.07]"
                aria-label="Cerrar"
              >
                <X size={18} />
              </button>
            </div>
            <div className="mt-6 space-y-4">
              {/* De qué zona son las horas que vienen debajo. Sin esto, un
                  "08:05" no dice si son las de casa o las del aeropuerto. */}
              <div className="flex items-center gap-2 rounded-[12px] bg-slate-100 px-3 py-2 dark:bg-white/[.07]">
                <Globe2 size={15} className="shrink-0 text-slate-500" />
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Horas en {zoneLabel.mode === "local" ? "hora local" : zoneLabel.title}
                  </p>
                  <p className="truncate text-xs text-slate-600 dark:text-slate-300">
                    {zoneLabel.detail}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Clock3 size={18} className="text-slate-400" />
                <div>
                  <p className="text-sm font-semibold">
                    {selected.startsAt
                      ? `${formatTimeForPreference(selected.startsAt, preferencia, timeZone, selected, "salida")}${
                          selected.endsAt
                            ? ` - ${formatTimeForPreference(selected.endsAt, preferencia, timeZone, selected, "llegada")}`
                            : ""
                        }`
                      : "Todo el día"}
                    {selected.endsAt
                      ? getDayOffsetForPreference(selected, preferencia, timeZone)
                      : ""}
                  </p>
                  <p className="text-xs text-slate-500">
                    {describeSelectedMoments(selected, preferencia, timeZone)}
                  </p>
                </div>
              </div>
              {(selected.firmaAt || selected.firmaTime) && (
                <div className="flex items-center gap-3">
                  <Pencil size={18} className="text-slate-400" />
                  <div>
                    <p className="text-xs text-slate-500">Firma</p>
                    <p className="text-sm font-semibold">
                      {formatFirmaTime(selected, timeZone)}
                    </p>
                    <p className="text-xs text-slate-500">
                      {selected.firmaAt
                        ? `En ${describeTimeZone(
                            getZoneForDisplay(selected, "firma", preferencia, timeZone),
                          )}`
                        : ""}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </motion.aside>
        </>
      )}
      {!readOnly && showManualModal && <ManualEventModal theme={theme} timeZone={timeZone} onClose={() => setShowManualModal(false)} onSave={onAddManualEvent} />}
    </div>
  );
}
