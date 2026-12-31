import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  Globe2,
  Pencil,
  Plane,
  Plus,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import airlinesCsv from "../../../airlines.csv?raw";
import { activityStyles } from "../../data/activityStyles";
import {
  activityColorStyle,
  getActivityPaletteColor,
  isHexColor,
} from "../../lib/activityColors";
import {
  formatTimeForPreference,
  describeHoursBadge,
  getDayOffsetForPreference,
  getZoneForDisplay,
  isLocalMode,
} from "../../lib/displayTime";
import { getAirportTimeZone } from "../../lib/airports";
import { buildMonthSegments } from "../../lib/matchCalendar";
import { MatchDayCell } from "./matchCalendar";
import { DayTimeline } from "./dayTimeline";
import { FriendPicker } from "./friendPicker";
import { buildCalendarEvents } from "./matchCalendar";
import {
  getActiveFlightNumber,
  getFlightRadarUrl,
  getNextFlightStatusChange,
} from "../../lib/flightStatus";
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

function dateTimeInputParts(instant, timeZone, fallbackDate, fallbackTime) {
  if (!instant) return { date: fallbackDate, time: fallbackTime };
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(instant));
  const value = (type) => parts.find((part) => part.type === type)?.value || "";
  return {
    date: `${value("year")}-${value("month")}-${value("day")}`,
    time: `${value("hour")}:${value("minute")}`,
  };
}

function ManualEventModal({ theme, timeZone, onClose, onSave, event: eventToEdit }) {
  const now = getDateInTimeZone(timeZone);
  const today = toDateInput(now);
  const [form, setForm] = useState(() => {
    const fallbackDate = eventToEdit?.year && eventToEdit?.month && eventToEdit?.day
      ? toDateInput(eventToEdit)
      : today;
    const start = dateTimeInputParts(eventToEdit?.startsAt, timeZone, fallbackDate, "09:00");
    const end = dateTimeInputParts(eventToEdit?.endsAt, timeZone, start.date, "10:00");
    return {
      title: eventToEdit?.label || "",
      description: eventToEdit?.desc || eventToEdit?.description || "",
      startDate: start.date,
      startTime: start.time,
      endDate: end.date,
      endTime: end.time,
      timeZone,
      allDay: Boolean(eventToEdit && !eventToEdit.startsAt && !eventToEdit.endsAt),
      visibility: eventToEdit?.visibility || "private",
    };
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (key) => (inputEvent) =>
    setForm((current) => ({ ...current, [key]: inputEvent.target.value }));
  const submit = async (submitEvent) => {
    submitEvent.preventDefault();
    if (!form.title.trim()) return setError("Escribe un título.");

    let startsAt = null;
    let endsAt = null;
    let startDate = null;
    if (form.allDay) {
      const calendarDate = new Date(`${form.startDate}T00:00:00.000Z`);
      if (
        !Number.isFinite(calendarDate.getTime()) ||
        calendarDate.toISOString().slice(0, 10) !== form.startDate
      ) {
        return setError("Indica una fecha válida.");
      }
      const [year, month, day] = form.startDate.split("-").map(Number);
      startDate = { year, month, day };
    } else {
      try {
        const [sy, sm, sd] = form.startDate.split("-").map(Number);
        const [ey, em, ed] = form.endDate.split("-").map(Number);
        startsAt = zonedDateTimeToUtc({ year: sy, month: sm, day: sd }, form.startTime, form.timeZone);
        endsAt = zonedDateTimeToUtc({ year: ey, month: em, day: ed }, form.endTime, form.timeZone);
      } catch {
        return setError("Revisa las fechas y horas del evento.");
      }
      if (!Number.isFinite(Date.parse(startsAt)) || !Number.isFinite(Date.parse(endsAt)) || Date.parse(endsAt) <= Date.parse(startsAt)) {
        return setError("La finalización debe ser posterior al comienzo.");
      }
      startDate = getDateInTimeZone(form.timeZone, startsAt);
    }

    setSaving(true);
    setError("");
    try {
      await onSave({
        ...(eventToEdit || {}),
        label: form.title.trim(),
        desc: form.description.trim(),
        startsAt,
        endsAt,
        type: eventToEdit?.type || "manual",
        source: "manual",
        visibility: form.visibility,
        day: startDate.day,
        month: startDate.month,
        year: startDate.year,
      });
      onClose();
    } catch (saveError) {
      setError(saveError.message || "No se pudo guardar el evento.");
    } finally {
      setSaving(false);
    }
  };
  const field = "mt-1 w-full rounded-[10px] border border-black/[.1] bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-white/[.1] dark:bg-white/[.06]";
  const editing = Boolean(eventToEdit);
  return <>
    <button aria-label="Cerrar editor de evento" onClick={onClose} className="fixed inset-0 z-50 bg-black/25 backdrop-blur-[2px]" />
    <form onSubmit={submit} className="fixed inset-x-3 bottom-3 z-[51] max-h-[calc(100vh-24px)] overflow-y-auto rounded-[22px] bg-white p-5 shadow-2xl dark:bg-[#181B20] sm:inset-x-auto sm:left-1/2 sm:top-1/2 sm:bottom-auto sm:w-[480px] sm:-translate-x-1/2 sm:-translate-y-1/2">
      <div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-semibold">{editing ? "Editar evento" : "Nuevo evento"}</h2><button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full bg-slate-100 dark:bg-white/[.08]" aria-label="Cerrar"><X size={18} /></button></div>
      <label className="block text-xs font-semibold">Título<input autoFocus value={form.title} onChange={set("title")} className={field} /></label>
      <label className="mt-3 block text-xs font-semibold">Descripción<textarea value={form.description} onChange={set("description")} rows={2} className={field} /></label>
      <label className="mt-3 flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={form.allDay} onChange={(inputEvent) => setForm((current) => ({ ...current, allDay: inputEvent.target.checked }))} />Todo el día</label>
      <div className="mt-3 grid grid-cols-2 gap-2"><label className="text-xs font-semibold">Comienzo<input type="date" value={form.startDate} onChange={set("startDate")} className={field} />{!form.allDay && <input type="time" value={form.startTime} onChange={set("startTime")} className={field} />}</label>{!form.allDay && <label className="text-xs font-semibold">Finalización<input type="date" value={form.endDate} onChange={set("endDate")} className={field} /><input type="time" value={form.endTime} onChange={set("endTime")} className={field} /></label>}</div>
      {!form.allDay && <label className="mt-3 block text-xs font-semibold">Uso horario<select value={form.timeZone} onChange={set("timeZone")} className={field}><option value={timeZone}>{timeZone} (actual)</option><option value="UTC">UTC</option><option value={Intl.DateTimeFormat().resolvedOptions().timeZone}>{Intl.DateTimeFormat().resolvedOptions().timeZone}</option></select></label>}
      <fieldset className="mt-4"><legend className="text-xs font-semibold">Visibilidad</legend><div className="mt-2 grid grid-cols-3 gap-2">{[["private", "Oculto"], ["friends", "Solo amigos"], ["public", "Visible"]].map(([value, label]) => <label key={value} className={`cursor-pointer rounded-[10px] border px-2 py-2 text-center text-xs font-semibold ${form.visibility === value ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-200" : "border-black/[.1] dark:border-white/[.1]"}`}><input type="radio" name="visibility" value={value} checked={form.visibility === value} onChange={set("visibility")} className="sr-only" />{label}</label>)}</div></fieldset>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}<button disabled={saving} className="mt-5 min-h-11 w-full rounded-[12px] bg-[#176BFF] font-semibold text-white disabled:opacity-60">{saving ? "Guardando…" : editing ? "Guardar cambios" : "Crear evento"}</button>
    </form>
  </>;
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
  now = Date.now(),
}) {
  const activeFlightNumber = getActiveFlightNumber(event, now);
  // Un tipo desconocido no debe romper el calendario: se pinta como manual.
  const s =
    activityStyles[event.situated ? "situated" : event.type] ||
    activityStyles.manual;
  const customColor = isHexColor(event.calendarColor) ? event.calendarColor : null;
  const slabStyle = customColor
    ? ""
    : event.calendarColor
      ? event.calendarColor[theme === "dark" ? "dark" : "light"]
      : theme === "dark" ? s.dark : s.light;
  const customColorStyle = customColor
    ? activityColorStyle(customColor, theme)
    : undefined;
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
      className={`slab flex w-full flex-col justify-center overflow-hidden rounded-[8px] border px-0.5 py-1 text-center transition hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${showsTime ? "min-h-[36px]" : "min-h-[22px]"} ${slabStyle} ${activeFlightNumber ? "ring-2 ring-emerald-500 ring-offset-1 ring-offset-white shadow-md dark:ring-emerald-400 dark:ring-offset-[#14171A]" : ""}`}
      data-in-flight={activeFlightNumber ? "true" : undefined}
      style={customColorStyle}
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
  now,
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
                now={now}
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
  restCodes = new Set(),
  timeZone,
  timeZonePreference,
  onToggleSlabTimes,
  onOpenSettings,
  onOpenSummary,
  onPeriodChange,
  onLogout,
  onAddManualEvent,
  currentUserId,
  onUpdateManualEvent,
  onDeleteManualEvent,
  includeManualEventsInPdf = true,
  readOnly = false,
  matchGroups = [],
  matchUsers = [],
  peopleCount = 2,
  friends = [],
  friendIds = [],
  onFriendIdsChange,
  matchColorFor,
  activityPalette = 0,
  showMatches = false,
  onToggleMatches,
  matchesLoading = false,
  publicCalendar = false,
}) {
  const [view, setView] = useState("mes");
  const [selected, setSelected] = useState(null);
  const [timelineDay, setTimelineDay] = useState(null);
  const [friendPickerOpen, setFriendPickerOpen] = useState(false);
  const [matchesPendingFriendSelection, setMatchesPendingFriendSelection] = useState(false);

  const [showManualModal, setShowManualModal] = useState(false);
  const [editingManualEvent, setEditingManualEvent] = useState(null);
  const [deletingManualEvent, setDeletingManualEvent] = useState(false);
  const [deleteManualError, setDeleteManualError] = useState("");
  const monthScrollRef = useRef(null);
  const monthTodayRef = useRef(null);
  const agendaTodayRef = useRef(null);
  const agendaDayRefs = useRef(new Map());
  const agendaHeaderRef = useRef(null);
  const hasMountedRef = useRef(false);
  const [currentTime, setCurrentTime] = useState(() => Date.now());

  const selectedAirlineName = getAirlineNameFromFlightNumber(selected?.flightNumber);
  const activeSelectedFlightNumber = getActiveFlightNumber(selected, currentTime);
  const deleteSelectedManualEvent = async () => {
    if (!selected?.id || !onDeleteManualEvent) return;
    if (!window.confirm(`¿Eliminar «${selected.label}»? Esta acción no se puede deshacer.`)) return;
    setDeletingManualEvent(true);
    setDeleteManualError("");
    try {
      await onDeleteManualEvent(selected);
      setSelected(null);
    } catch (error) {
      setDeleteManualError(error.message || "No se pudo eliminar el evento.");
    } finally {
      setDeletingManualEvent(false);
    }
  };
  // La preferencia llega como prop; el perfil es el respaldo para las pantallas
  // que monten el calendario sin pasarla (la vista pública, por ejemplo).
  const preferencia = timeZonePreference || profile?.displayTimeZone || "base";
  // El aviso de la zona vive en AppNav (panel de la izquierda en escritorio,
  // franja sobre la barra inferior en compacto): en la cabecera empujaba todo
  // el contenido hacia abajo. Al nav solo le llega si los horarios están
  // visibles, que es cuando la zona importa.
  useEffect(() => {
    // La clase se toma de la ventana: en un entorno con varias ventanas (tests
    // con jsdom, por ejemplo) el CustomEvent global no es el del destino y
    // dispatchEvent lo rechaza.
    const Evento = window.CustomEvent || CustomEvent;
    window.dispatchEvent(
      new Evento("calendar:times-visible", { detail: Boolean(showSlabTimes) }),
    );
  }, [showSlabTimes]);
  // La del modal, que sí es de un evento concreto: en Local puede ser la de su
  // origen y no la del calendario.
  const opcionesZona = {
    baseIata: profile?.base,
    baseTimeZone: getAirportTimeZone(profile?.base),
    displayTimeZone: timeZone,
  };
  const zonaGalleta = describeHoursBadge(selected || {}, preferencia, opcionesZona);
  const zonaCoincidencia = describeHoursBadge({}, preferencia, opcionesZona);
  // La firma se lee en la misma zona que el resto del modal: en Local, la del
  // aeropuerto donde se firma (el origen del primer tramo). Antes se leía en la
  // zona de la vista, que solo coincidía cuando era la base.
  const firmaGalleta = selected?.firmaAt
    ? formatTimeForPreference(
        selected.firmaAt,
        preferencia,
        timeZone,
        selected,
        "firma",
      )
    : formatFirmaTime(selected || {}, timeZone);
  const scheduleEvents = schedule.events || schedule;
  const hasSelectedFriends = friends.some((friend) => friendIds.includes(friend.id));
  const matchesVisible = showMatches && hasSelectedFriends;
  const today = getDateInTimeZone(timeZone);

  useEffect(() => {
    // Si se desmarca la última amistad desde «Ver», vuelve a actividades y
    // evita que Coincidencias reaparezca activa al seleccionar otra persona.
    if (showMatches && !hasSelectedFriends) onToggleMatches?.();
  }, [showMatches, hasSelectedFriends, onToggleMatches]);

  const openFriendsForMatches = () => {
    setMatchesPendingFriendSelection(true);
    setFriendPickerOpen(true);
  };
  const handleFriendIdsChange = (nextIds) => {
    onFriendIdsChange?.(nextIds);
    const hasNextFriend = friends.some((friend) => nextIds.includes(friend.id));
    if (!matchesPendingFriendSelection || !hasNextFriend) return;
    setMatchesPendingFriendSelection(false);
    setFriendPickerOpen(false);
    if (!matchesVisible) onToggleMatches?.();
  };
  const handleFriendPickerOpenChange = (open) => {
    setFriendPickerOpen(open);
    if (!open) setMatchesPendingFriendSelection(false);
  };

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
        const label = String(event.label || "").trim().toUpperCase();
        const isRestEvent =
          event.type === "rest" || restCodes.has?.(label);
        if (!showRestDayEvents && isRestEvent) return;
        const datedEvent = {
          ...event,
          calendarColor:
            hasSelectedFriends && matchColorFor
              ? matchColorFor("me")
              : getActivityPaletteColor(activityPalette, event),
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
  /* Las actividades de las amistades elegidas se cuelgan del mismo mapa, cada
   * una con el color de su dueño. Así el mes enseña a la vez tus vuelos y los
   * suyos: de un vistazo se entiende por qué un día coincidís y otro no, sin
   * cambiar de lectura ni abrir otra pantalla.
   *
   * `buildCalendarEvents` devuelve el día del mes como número, mientras que tú
   * ya estás en `AAAA-M-D`: se normaliza aquí para que ambos caigan en la
   * misma casilla. */
  const eventosDeAmigos = buildCalendarEvents(
    matchUsers,
    friends.map((friend) => friend.id),
    {
      timeZone,
      colorFor: matchColorFor,
      visibleMonth: schedulePeriod.month,
      visibleYear: schedulePeriod.year,
    },
  );
  Object.entries(eventosDeAmigos).forEach(([dia, dayEvents]) => {
    // La preferencia «¿Mostrar días libres?» pertenece a quien está mirando
    // este calendario y aplica igual a su agenda y a la de sus amistades.
    const actividadesVisibles = dayEvents.filter(
      (event) => showRestDayEvents || event.type !== "rest",
    );
    if (!actividadesVisibles.length) return;
    const clave = `${schedulePeriod.year}-${schedulePeriod.month}-${dia}`;
    (eventsByVisibleDay[clave] ||= []).push(...actividadesVisibles);
  });
  // Ordenar otra vez: los turnos del amigo acaban de entrar y tienen hora.
  Object.values(eventsByVisibleDay).forEach((dayEvents) => {
    dayEvents.sort((left, right) => {
      const leftTime = Date.parse(left.startsAt || left.firmaAt || "") || 0;
      const rightTime = Date.parse(right.startsAt || right.firmaAt || "") || 0;
      return leftTime - rightTime;
    });
  });
  const nextFlightStatusChange = getNextFlightStatusChange(
    Object.values(eventsByVisibleDay).flat(),
    currentTime,
  );
  useEffect(() => {
    if (nextFlightStatusChange === null) return undefined;
    const timeout = window.setTimeout(
      () => setCurrentTime(Date.now()),
      Math.max(0, nextFlightStatusChange - Date.now() + 1),
    );
    return () => window.clearTimeout(timeout);
  }, [nextFlightStatusChange]);

  /* Las coincidencias, colocadas en la rejilla del mes. Es la misma rejilla
   * que el modo actividades: solo cambia lo que se dibuja dentro de la
   * casilla, para que la transición no rompa el sitio donde estaba mirando. */
  const segmentsByDay = buildMonthSegments(matchGroups, {
    peopleCount,
    timeZone,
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
    const create = () => {
      if (readOnly) return;
      setEditingManualEvent(null);
      setShowManualModal(true);
    };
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
    // En compacto, la reserva inferior se reduce cuando Horarios está apagado,
    // para que el calendario aproveche ese hueco; al activarlo se conserva el
    // espacio de la franja horaria. En escritorio sigue aplicando lg:pb-8.
    <div
      className={`mx-auto flex h-[100dvh] min-h-0 max-w-[1500px] flex-col overflow-hidden px-3 ${showSlabTimes ? "pb-24" : "pb-[calc(64px+env(safe-area-inset-bottom))]"} pt-3 sm:px-5 lg:px-7 ${publicCalendar ? "lg:pb-16" : "lg:pb-8"} lg:pt-5`}
    >
      <div ref={view === "agenda" ? agendaHeaderRef : undefined} className={`shrink-0 ${view === "agenda" ? "sticky top-0 z-20 -mx-3 bg-[#F5F6F8] px-3 pb-2 pt-3 dark:bg-[#090B10] sm:-mx-5 sm:px-5 lg:-mx-7 lg:px-7" : ""}`}>
        {/* Sin el aviso de zona encima: ahora vive en AppNav, así que aquí no
            hay nada que empuje el mes hacia abajo. */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-y-2 lg:flex lg:justify-start">
          <div className="lg:order-1">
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

          <div className="col-start-2 row-start-1 flex rounded-[12px] bg-slate-200/70 p-1 dark:bg-white/[.07] lg:order-3 lg:ml-3">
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

          {friends.length > 0 && (
            <div className="col-span-2 row-start-2 flex min-w-0 items-center justify-between gap-2 lg:order-2 lg:ml-auto">
              <FriendPicker
                friends={friends}
                selectedIds={friendIds}
                onChange={handleFriendIdsChange}
                colorFor={matchColorFor}
                open={friendPickerOpen}
                onOpenChange={handleFriendPickerOpenChange}
                className="min-w-0 flex-1 lg:w-[190px] lg:flex-none"
              />
              {onToggleMatches && view === "mes" && (
                <div className="flex shrink-0 rounded-[12px] bg-slate-200/70 p-1 dark:bg-white/[.07]">
                  {[
                    [false, "Actividades"],
                    [true, "Coincidencias"],
                  ].map(([value, etiqueta]) => (
                    <button
                      key={etiqueta}
                      type="button"
                      onClick={() => {
                        if (value && !hasSelectedFriends) {
                          openFriendsForMatches();
                          return;
                        }
                        if (value !== matchesVisible) onToggleMatches();
                      }}
                      aria-pressed={matchesVisible === value}
                      className={`min-h-8 rounded-[9px] px-3 text-xs font-semibold transition ${
                        matchesVisible === value
                          ? "bg-white text-slate-950 shadow-sm dark:bg-white/15 dark:text-white"
                          : "text-slate-500"
                      }`}
                    >
                      {etiqueta}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {matchesVisible && view === "mes" && matchesLoading ? (
        <section className="mt-4 flex flex-col items-center gap-3 rounded-[18px] border border-black/[.07] bg-white px-6 py-12 text-center dark:border-white/[.08] dark:bg-[#14171A] sm:rounded-[22px]">
          <span
            className="h-6 w-6 animate-spin rounded-full border-2 border-slate-200 border-t-[#176BFF]"
            aria-hidden="true"
          />
          <p className="text-sm font-semibold">Buscando coincidencias…</p>
          <p className="max-w-sm text-xs text-slate-500 dark:text-slate-400">
            Estamos leyendo las programaciones de tus amistades.
          </p>
        </section>
      ) : matchesVisible && view === "mes" && !matchUsers.length ? (
        <section className="mt-4 flex flex-col items-center gap-3 rounded-[18px] border border-dashed border-black/[.12] bg-white px-6 py-12 text-center dark:border-white/[.15] dark:bg-[#14171A] sm:rounded-[22px]">
          <p className="text-sm font-semibold">
            No hay programación disponible para esta selección
          </p>
          <button
            type="button"
            onClick={() => setFriendPickerOpen(true)}
            className="mt-1 rounded-full bg-[#176BFF] px-4 py-2 text-sm font-semibold text-white"
          >
            Elegir otras amistades
          </button>
        </section>
      ) : view === "mes" ? (
        <motion.section
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className={`mt-4 flex min-h-0 ${publicCalendar ? "flex-1" : "flex-[0_1_auto] lg:flex-1"} flex-col overflow-hidden rounded-[18px] border border-black/[.07] bg-white shadow-sm dark:border-white/[.08] dark:bg-[#14171A] sm:rounded-[22px]`}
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
          <div ref={monthScrollRef} className={`min-h-0 ${publicCalendar ? "flex-1" : "flex-[0_1_auto] lg:flex-1"} overflow-y-auto overscroll-contain`}>
            <div className={`grid grid-cols-7 ${publicCalendar ? "min-h-full [align-content:safe_center]" : ""}`}>
              {monthDays.map((day, index) => {
                // Solo en la rejilla del mes: la agenda tiene su propia forma.
                if (matchesVisible && view === "mes") {
                  const fecha = new Date(day.year, day.month - 1, day.day);
                  return (
                    <MatchDayCell
                      key={index}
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
                      isOutsideMonth={
                        day.month !== day.visibleMonth ||
                        day.year !== day.visibleYear
                      }
                      isLastRow={index >= monthDays.length - 7}
                      segments={
                        // Misma clave que buildMonthSegments: el mes y el día
                        // van con cero («2026-12-02»), no a pelo.
                        segmentsByDay.get(
                          `${day.year}-${String(day.month).padStart(2, "0")}-${String(day.day).padStart(2, "0")}`,
                        ) || []
                      }
                      onSelect={() =>
                        setTimelineDay({
                          year: fecha.getFullYear(),
                          month: fecha.getMonth() + 1,
                          day: fecha.getDate(),
                        })
                      }
                    />
                  );
                }
                return (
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
                  now={currentTime}
                  onSelect={setSelected}
                />
                );
              })}
            </div>
          </div>
        </motion.section>
      ) : (
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-4 min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain"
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
                      now={currentTime}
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
            className="fixed inset-x-0 bottom-0 z-50 max-h-[calc(100dvh-24px)] overflow-y-auto rounded-t-[28px] bg-white p-5 pb-[max(24px,env(safe-area-inset-bottom))] shadow-2xl dark:bg-[#181B20] sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-[380px] sm:rounded-[24px]"
          >
            <div className="mx-auto mb-5 h-1 w-10 rounded-full bg-slate-200 dark:bg-white/15 sm:hidden" />
            <div className="flex items-start justify-between">
              <div>
                <div className="flex flex-wrap gap-2">
                  {activeSelectedFlightNumber && (
                    <a
                      href={getFlightRadarUrl(activeSelectedFlightNumber)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`¡Volando! Seguir ${activeSelectedFlightNumber} en FlightRadar24`}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-100 px-2 py-1 text-xs font-bold text-emerald-800 shadow-sm transition hover:bg-emerald-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-emerald-400/30 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:bg-emerald-900/70"
                    >
                      <Plane size={13} aria-hidden="true" />¡Volando!
                    </a>
                  )}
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
                </div>
              </div>
              {(selected.firmaAt || selected.firmaTime) && (
                <div className="flex items-center gap-3">
                  <Pencil size={18} className="text-slate-400" />
                  <div>
                    <p className="text-xs text-slate-500">Firma</p>
                    <p className="text-sm font-semibold">
                      {firmaGalleta}
                    </p>
                  </div>
                </div>
              )}
              {/* La zona, debajo de todo lo que tiene hora. Va sin caja: una
                  píldora gris a 11px se lee como un detalle secundario y esto
                  es justo lo que hay que mirar antes de fiarse de las horas.
                  Se marca con un filete de color y tipografía, y se separa del
                  resto para que no compita con la firma. */}
              <p
                className={`flex items-center gap-2 border-t pt-3 text-[13px] font-semibold tracking-[-0.01em] ${
                  isLocalMode(preferencia)
                    ? "border-amber-200 text-amber-700 dark:border-amber-900/60 dark:text-amber-300"
                    : "border-black/[.06] text-slate-700 dark:border-white/[.08] dark:text-slate-200"
                }`}
              >
                <Globe2
                  size={15}
                  className={`shrink-0 ${
                    isLocalMode(preferencia)
                      ? "text-amber-500 dark:text-amber-400"
                      : "text-[#176BFF]"
                  }`}
                />
                {zonaGalleta}
              </p>
            </div>
            {deleteManualError && <p role="alert" className="mt-4 text-sm text-red-600">{deleteManualError}</p>}
            {!readOnly && selected.source === "manual" && selected.ownerId === currentUserId && (
              <div className="mt-5 flex justify-end gap-2 border-t border-black/[.06] pt-3 dark:border-white/[.08]">
                <button
                  type="button"
                  onClick={() => {
                    setEditingManualEvent(selected);
                    setSelected(null);
                  }}
                  className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[10px] border border-black/[.08] px-3 text-xs font-semibold text-slate-700 transition hover:bg-black/[.04] dark:border-white/[.1] dark:text-slate-200 dark:hover:bg-white/[.06]"
                >
                  <Pencil size={14} />Editar
                </button>
                <button
                  type="button"
                  onClick={deleteSelectedManualEvent}
                  disabled={deletingManualEvent}
                  className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[10px] bg-red-50 px-3 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-60 dark:bg-red-950/30 dark:text-red-200 dark:hover:bg-red-950/50"
                >
                  <Trash2 size={14} />{deletingManualEvent ? "Eliminando…" : "Eliminar"}
                </button>
              </div>
            )}
          </motion.aside>
        </>
      )}
      {!readOnly && showManualModal && (
        <ManualEventModal
          theme={theme}
          timeZone={timeZone}
          onClose={() => setShowManualModal(false)}
          onSave={onAddManualEvent}
        />
      )}
      {!readOnly && editingManualEvent && (
        <ManualEventModal
          theme={theme}
          timeZone={timeZone}
          event={editingManualEvent}
          onClose={() => setEditingManualEvent(null)}
          onSave={onUpdateManualEvent}
        />
      )}
      {timelineDay && (
        <DayTimeline
          year={timelineDay.year}
          month={timelineDay.month}
          day={timelineDay.day}
          users={[
            { id: "me", username: "Tú", events: Object.values(scheduleEvents || {}).flat() },
            // Esta fila propia ya está añadida arriba; evitar duplicarla si
            // un llamador incluye «me» entre las personas visibles.
            ...matchUsers.filter((user) => user.id !== "me"),
          ]}
          groups={matchGroups}
          timeZone={timeZone}
          timeZoneLabel={zonaCoincidencia}
          colorFor={matchColorFor}
          onClose={() => setTimelineDay(null)}
        />
      )}
    </div>
  );
}
