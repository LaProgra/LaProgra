import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { BarChart3, Clock3, Download, Eye, EyeOff, Moon, Sun } from "lucide-react";
import { LaPrograMark } from "../components/shared";
import { describeHoursBadge } from "../lib/displayTime";
import { getAirportTimeZone } from "../importers";
import { getDisplayTimeZone, getDateInTimeZone } from "../lib/timeZone";
import { CalendarView } from "./app/calendarView";
import { TimeZoneNotice } from "./app/appNav";
import { readThemePreference, writeThemePreference } from "../lib/themePreference";
import { PwaInstallPrompt } from "../components/PwaInstallPrompt";

const SummaryView = lazy(() =>
  import("./app/summaryView").then(({ SummaryView: Component }) => ({
    default: Component,
  })),
);

// El PIN viaja en claro (TLS) y lo valida la base de datos. Antes se mandaba
// el SHA-256 del PIN: quien lo viera en la red entraba sin conocerlo.
async function verifyCalendar(username, pin) {
  const response = await fetch(
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/public-calendar`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, pin }),
    },
  );
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(body.error || "No se puede mostrar este calendario.");
  return body;
}

function PublicCalendarNavigation({
  view,
  onViewChange,
  showSlabTimes,
  theme,
  onThemeToggle,
  onCalendarAction,
}) {
  const [actionsOpen, setActionsOpen] = useState(false);

  useEffect(() => {
    if (!actionsOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setActionsOpen(false);
    };
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [actionsOpen]);

  useEffect(() => setActionsOpen(false), [view]);

  return (
    <>
      <nav
        aria-label="Navegación del calendario público"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-black/[.08] bg-white/90 px-3 pb-[max(8px,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-xl dark:border-white/[.08] dark:bg-[#14171A]/90"
      >
        <div className="mx-auto flex max-w-[1500px] items-center justify-between px-1 sm:px-2 lg:px-4">
          <button
            type="button"
            onClick={() =>
              view === "calendar"
                ? setActionsOpen((open) => !open)
                : onViewChange("calendar")
            }
            aria-label={view === "calendar" ? "Acciones del calendario público" : "Volver al calendario"}
            aria-expanded={view === "calendar" && actionsOpen}
            className="grid h-11 w-11 place-items-center rounded-[14px] transition hover:bg-black/[.05] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-white/[.07]"
          >
            <LaPrograMark compact />
          </button>
          <button
            type="button"
            onClick={() => onViewChange("summary")}
            aria-label="Abrir resumen público"
            aria-pressed={view === "summary"}
            className={`grid h-11 w-11 place-items-center rounded-[14px] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${view === "summary" ? "bg-blue-50 text-[#176BFF] dark:bg-blue-500/15 dark:text-blue-300" : "hover:bg-black/[.05] dark:hover:bg-white/[.07]"}`}
          >
            <BarChart3 size={22} />
          </button>
        </div>
      </nav>
      {actionsOpen && view === "calendar" && (
        <>
          <button
            type="button"
            aria-label="Cerrar acciones del calendario público"
            onClick={() => setActionsOpen(false)}
            className="fixed inset-0 z-[90] bg-black/25 backdrop-blur-[1px]"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Acciones del calendario público"
            className="fixed left-1/2 top-1/2 z-[91] w-[min(22rem,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 rounded-[22px] border border-black/[.08] bg-white p-3 shadow-2xl dark:border-white/[.08] dark:bg-[#181B20]"
          >
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setActionsOpen(false);
                  onCalendarAction("download");
                }}
                className="flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-[15px] bg-slate-50 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:bg-white/[.06] dark:text-slate-200 dark:hover:bg-white/[.1]"
              >
                <Download size={19} />Descargar PDF
              </button>
              <button
                type="button"
                onClick={() => {
                  setActionsOpen(false);
                  onCalendarAction("toggle-times");
                }}
                aria-pressed={showSlabTimes}
                className={`flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-[15px] text-[11px] font-semibold transition ${showSlabTimes ? "bg-[#176BFF] text-white" : "bg-slate-50 text-slate-700 hover:bg-slate-100 dark:bg-white/[.06] dark:text-slate-200 dark:hover:bg-white/[.1]"}`}
              >
                <Clock3 size={19} />Horarios
              </button>
              <button
                type="button"
                onClick={onThemeToggle}
                aria-label={theme === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
                className="flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-[15px] bg-slate-50 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:bg-white/[.06] dark:text-slate-200 dark:hover:bg-white/[.1]"
              >
                {theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}
                {theme === "dark" ? "Modo claro" : "Modo oscuro"}
              </button>
            </div>
          </section>
        </>
      )}
    </>
  );
}

export function PublicCalendar({ username }) {
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [data, setData] = useState(null);
  const [schedulePeriod, setSchedulePeriod] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showSlabTimes, setShowSlabTimes] = useState(false);
  const [activeView, setActiveView] = useState("calendar");
  const [theme, setTheme] = useState(readThemePreference);
  useEffect(() => writeThemePreference(theme), [theme]);
  useEffect(() => {
    const previousTitle = document.title;
    const titleMeta = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    const previousMetaTitle = titleMeta?.content;
    const publicAppTitle = `@${username}`;
    document.title = `${publicAppTitle} · LaProgra`;
    if (titleMeta) titleMeta.content = publicAppTitle;
    return () => {
      document.title = previousTitle;
      if (titleMeta && previousMetaTitle !== undefined) titleMeta.content = previousMetaTitle;
    };
  }, [username]);
  const toggleTheme = () => setTheme((current) => current === "dark" ? "light" : "dark");
  const submit = async (event) => {
    event.preventDefault();
    if (pin.length !== 8) return setError("Introduce un PIN de 8 dígitos.");
    setLoading(true);
    setError("");
    try {
      const calendarData = await verifyCalendar(username, pin);
      const timeZonePreference =
        calendarData.timeZone || calendarData.profile?.displayTimeZone || "base";
      const baseIata = calendarData.profile?.base;
      const baseTimeZone = baseIata ? getAirportTimeZone(baseIata) : "";
      const displayTimeZone = getDisplayTimeZone(
        timeZonePreference,
        baseTimeZone,
      );
      const today = getDateInTimeZone(displayTimeZone);
      setData(calendarData);
      setSchedulePeriod({ month: today.month, year: today.year });
    } catch (verifyError) {
      setError(verifyError.message);
    } finally {
      setLoading(false);
    }
  };
  const timeZonePreference =
    data?.timeZone || data?.profile?.displayTimeZone || "base";
  const baseIata = data?.profile?.base;
  const baseTimeZone = baseIata ? getAirportTimeZone(baseIata) : "";
  const timeZone = getDisplayTimeZone(timeZonePreference, baseTimeZone);
  const timeZoneNotice = describeHoursBadge({}, timeZonePreference, {
    baseIata: data?.profile?.base,
    baseTimeZone,
    displayTimeZone: timeZone,
  });
  const calendarEvents = useMemo(() => {
    if (!Array.isArray(data?.events)) return data?.events || {};
    return data.events.reduce((eventsByDay, event) => {
      const day = String(event.day || 1);
      (eventsByDay[day] ||= []).push(event);
      return eventsByDay;
    }, {});
  }, [data?.events]);

  if (!data)
    return (
      <div className={theme === "dark" ? "dark" : ""}>
        <main className={`grid min-h-screen place-items-center px-5 ${theme === "dark" ? "bg-[#090B10] text-white" : "bg-[#F5F6F8] text-slate-950"}`}>
        <form
          onSubmit={submit}
          className="w-full max-w-sm rounded-[22px] bg-white p-6 shadow-sm dark:bg-[#14171A]"
        >
          <h1 className="text-2xl font-semibold">Calendario de @{username}</h1>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
            Introduce el PIN para continuar.
          </p>
          <div className="relative mt-5">
            <input
              autoFocus
              type={showPin ? "text" : "password"}
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
              className="min-h-12 w-full rounded-[12px] border border-black/10 bg-white px-3 pr-12 text-center text-xl tracking-[.4em] outline-none focus:border-blue-500 dark:border-white/10 dark:bg-white/[.05]"
              aria-label="PIN"
            />
            <button
              type="button"
              onClick={() => setShowPin((visible) => !visible)}
              aria-label={showPin ? "Ocultar PIN" : "Mostrar PIN"}
              aria-pressed={showPin}
              className="absolute inset-y-0 right-1 grid w-10 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              {showPin ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>
          <button
            disabled={loading}
            className="mt-4 min-h-11 w-full rounded-[12px] bg-[#176BFF] font-semibold text-white disabled:opacity-60"
          >
            {loading ? "Comprobando…" : "Ver calendario"}
          </button>
          {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
        </form>
        </main>
        <PwaInstallPrompt theme={theme} appName={`@${username}`} />
      </div>
    );
  const schedule = { events: calendarEvents, period: schedulePeriod };
  const onCalendarAction = (action) => {
    if (action === "toggle-times") {
      setShowSlabTimes((current) => !current);
      return;
    }
    const Evento = window.CustomEvent || CustomEvent;
    window.dispatchEvent(new Evento(`calendar:${action}`));
  };

  return (
    <div className={theme === "dark" ? "dark" : ""}>
      {/* El tema oscuro va en un antepasado para que dark:* afecte a toda la vista. */}
      <div className={`${activeView === "calendar" ? "h-[100dvh] overflow-hidden" : "min-h-screen overflow-y-auto"} ${theme === "dark" ? "bg-[#090B10] text-white" : "bg-[#F5F6F8] text-slate-950"}`}>
      {activeView === "calendar" ? (
        <CalendarView
          theme={theme}
          profile={data.profile}
          schedule={schedule}
          timeZone={timeZone}
          timeZonePreference={timeZonePreference}
          onPeriodChange={setSchedulePeriod}
          includeManualEventsInPdf={data.includeManualEventsInPdf}
          showRestDayEvents={data.showRestDayEvents}
          showSlabTimes={showSlabTimes}
          onToggleSlabTimes={() => setShowSlabTimes((current) => !current)}
          publicCalendar
          readOnly
        />
      ) : (
        <Suspense
          fallback={<div className="min-h-screen bg-[#F5F6F8] dark:bg-[#090B10]" aria-label="Cargando resumen" />}
        >
          <SummaryView
            schedule={schedule}
            schedulePeriod={schedulePeriod}
            timeZone={timeZone}
            profile={data.profile}
            onPeriodChange={setSchedulePeriod}
            reserveBottomNav
          />
        </Suspense>
      )}
      {activeView === "calendar" && showSlabTimes && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 px-3">
          <div className="mx-auto max-w-md">
            <TimeZoneNotice display={timeZoneNotice} preference={timeZonePreference} />
          </div>
        </div>
      )}
      <PublicCalendarNavigation
        view={activeView}
        onViewChange={setActiveView}
        showSlabTimes={showSlabTimes}
        theme={theme}
        onThemeToggle={toggleTheme}
        onCalendarAction={onCalendarAction}
      />
      <PwaInstallPrompt theme={theme} appName={`@${username}`} aboveBottomNav />
      </div>
    </div>
  );
}
