import { useEffect, useMemo, useState } from "react";
import { BarChart3, CalendarDays, Clock3, Download, Globe2, LogOut, Menu, Plus, Settings, Users, X } from "lucide-react";
import { AlertDot, LaPrograMark, ProfileMenuMark } from "../../components/shared";
import {
  describeHoursBadge,
  describeTimeZone,
  describeTimeZonePreference,
  isLocalMode,
} from "../../lib/displayTime";

export function TimeZoneSelector({
  timeZonePreference = "base",
  baseIata,
  baseTimeZone,
  displayTimeZone,
  onTimeZoneChange,
}) {
  const browserTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const esModoFijo = ["base", "UTC", "local"].includes(timeZonePreference);
  const esOtro = !esModoFijo;
  const actual = describeTimeZonePreference(timeZonePreference, {
    baseIata,
    baseTimeZone,
    displayTimeZone,
  });

  // La lista se pide una sola vez, no en cada render: son cientos de zonas y
  // reconstruirla en cada cambio de pantalla se nota.
  const timeZones = useMemo(
    () =>
      typeof Intl.supportedValuesOf === "function"
        ? Intl.supportedValuesOf("timeZone")
        : [browserTimeZone],
    [browserTimeZone],
  );
  const otraZona = esOtro ? timeZonePreference : browserTimeZone;
  const zonasDisponibles = timeZones.includes(otraZona)
    ? timeZones
    : [otraZona, ...timeZones];

  const updateTimeZone = (timeZone) => {
    Promise.resolve(onTimeZoneChange?.(timeZone)).catch((error) => {
      console.error("No se pudo guardar el uso horario", error);
    });
  };

  return (
    <div className="mt-auto rounded-[16px] bg-slate-50 p-3 dark:bg-white/[.04]">
      <label
        className="flex items-center gap-1.5 text-xs font-semibold"
        htmlFor="time-zone-mode"
      >
        <Globe2 size={13} className="text-slate-400" />
        Uso horario
      </label>
      <select
        id="time-zone-mode"
        value={esOtro ? "otro" : timeZonePreference}
        onChange={(event) => {
          const siguiente = event.target.value;
          updateTimeZone(siguiente === "otro" ? browserTimeZone : siguiente);
        }}
        className="mt-1 w-full bg-transparent text-xs text-slate-500 outline-none dark:text-slate-400"
      >
        <option value="base">
          Base{baseIata ? ` (${baseIata})` : ""}
        </option>
        <option value="local">Local</option>
        <option value="UTC">UTC</option>
        <option value="otro">Otro…</option>
      </select>
      {esOtro && (
        <select
          value={otraZona}
          onChange={(event) => updateTimeZone(event.target.value)}
          className="mt-2 w-full rounded-[8px] bg-white px-2 py-1.5 text-xs text-slate-600 outline-none dark:bg-white/[.08] dark:text-slate-300"
          aria-label="Elegir otro uso horario"
        >
          {zonasDisponibles.map((timeZone) => (
            <option key={timeZone} value={timeZone}>
              {describeTimeZone(timeZone)}
            </option>
          ))}
        </select>
      )}
      {/* Qué se está viendo, en una línea. Sin esto, "Local" no dice en qué
          zona está cada hora, y con "Otro" no se sabe cuál se eligió. */}
      <p
        className="mt-1.5 flex items-start gap-1 text-[11px] leading-tight text-slate-500 dark:text-slate-400"
        aria-live="polite"
      >
        <span className="font-semibold text-slate-700 dark:text-slate-200">
          {actual.title}
        </span>
      </p>
      <p className="text-[11px] leading-tight text-slate-400">{actual.detail}</p>
    </div>
  );
}

/**
 * De qué zona son las horas que se ven en el calendario.
 *
 * Vivía en la cabecera del calendario, y ahí empujaba hacia abajo todo el
 * contenido en cada pantalla. Ahora va donde no ocupa el alto de la vista: en
 * el panel de la izquierda en escritorio y en una franja fina encima de la
 * barra inferior en compacto.
 *
 * Solo tiene sentido con el calendario delante y los horarios activados.
 */
export function TimeZoneNotice({ display, preference, className = "" }) {
  if (!display) return "";
  const local = isLocalMode(preference);
  return (
    <div
      role="status"
      className={`flex items-center gap-1.5 rounded-[10px] border px-2 py-1.5 text-[11px] leading-tight ${local ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200" : "border-black/[.06] bg-white text-slate-600 dark:border-white/[.08] dark:bg-[#14171A] dark:text-slate-300"} ${className}`}
    >
      <Globe2 size={13} className={`shrink-0 ${local ? "text-amber-500 dark:text-amber-400" : "text-slate-400"}`} />
      <span className="min-w-0 truncate font-semibold">{display}</span>
    </div>
  );
}

export function AppNav({
  active,
  setActive,
  desktop = false,
  timeZonePreference,
  baseIata,
  baseTimeZone,
  displayTimeZone,
  onTimeZoneChange,
  onLogout,
  syncFailure = null,
  showTimeZoneNotice = false,
  onOpenFriends,
}) {
  const [compactMenuOpen, setCompactMenuOpen] = useState(false);
  // En escritorio, PDF y uso horario viven en un sub-menu: en la columna
  // ocupaban una fila entera de botones y el selector, y entre los dos repetian
  // lo que ya se ve en el calendario.
  const [desktopMenuOpen, setDesktopMenuOpen] = useState(false);
  const hasSyncFailure = Boolean(syncFailure);
  // La frase es la misma para las dos ubicaciones: en Local cada hora va en la
  // zona de su aeropuerto, así que no se nombra ciudad.
  const avisoZona = describeHoursBadge({}, timeZonePreference || "base", {
    baseIata,
    baseTimeZone,
    displayTimeZone,
  });
  // Los horarios se pueden activar desde esta misma barra o desde la cabecera
  // del calendario, así que el estado llega por evento y no por prop: montarlo
  // en App obligaría a subir y bajar el estado por toda la jerarquía.
  const [timesVisible, setTimesVisible] = useState(false);
  useEffect(() => {
    const onTimes = (event) => setTimesVisible(Boolean(event.detail));
    window.addEventListener("calendar:times-visible", onTimes);
    return () => window.removeEventListener("calendar:times-visible", onTimes);
  }, []);
  useEffect(() => {
    if (!compactMenuOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setCompactMenuOpen(false);
    };
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [compactMenuOpen]);
  const avisoVisible =
    (showTimeZoneNotice || timesVisible) &&
    active === "calendar" &&
    Boolean(avisoZona);
  const items = [
    ["calendar", CalendarDays, "Calendario"],
    ["summary", BarChart3, "Resumen"],
    ["compare", Users, "Amigos"],
    ["settings", Settings, "Ajustes"],
  ];

  const runCalendarAction = (action) => {
    setCompactMenuOpen(false);
    // La clase se toma de la ventana: con más de una ventana montada (tests con
    // jsdom) el CustomEvent global no es el del destino y dispatchEvent lo
    // rechaza. Mismo motivo que en calendarView.
    const Evento = window.CustomEvent || CustomEvent;
    window.dispatchEvent(new Evento(`calendar:${action}`));
  };

  if (desktop) {
    return (
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[236px] flex-col border-r border-black/[.06] bg-white px-4 py-5 dark:border-white/[.07] dark:bg-[#101216] lg:flex">
        <button
          type="button"
          onClick={() => setActive("calendar")}
          aria-label="Ir al calendario"
          className="w-full rounded-[14px] p-2 text-left transition hover:bg-black/[.05] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-white/[.07]"
        >
          <LaPrograMark alert={hasSyncFailure} />
        </button>
        <nav className="mt-10 space-y-1">
          {items.map(([id, Icon, label]) => (
            <button
              key={id}
              // Amigos se abre como modal sobre el calendario, sin cambiar de
              // pantalla ni perder el mes que estabas mirando.
              onClick={() => (id === "compare" ? onOpenFriends?.() : setActive(id))}
              className={`flex min-h-11 w-full items-center gap-3 rounded-[13px] px-3 text-sm font-semibold transition ${active === id ? "bg-blue-50 text-[#176BFF] dark:bg-blue-950/50 dark:text-blue-300" : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/[.06]"}`}
            >
              <Icon size={19} />
              {label}
              {id === "settings" && hasSyncFailure && (
                <AlertDot className="ml-auto h-2.5 w-2.5 ring-transparent" />
              )}
            </button>
          ))}
        </nav>
        <div className="relative mt-auto">
          {/* El aviso va aquí arriba, pegado a los botones, y no en la
              cabecera del calendario: así no empuja el contenido hacia abajo. */}
          {/* Con el sub-menú abierto se esconde: el panel flotante se abre
              justo encima y, si no, lo taparía. */}
          {avisoVisible && !desktopMenuOpen && (
            <TimeZoneNotice
              display={avisoZona}
              preference={timeZonePreference}
              className="mb-3"
            />
          )}
          {active === "calendar" && (
            <>
              {/* La fila de siempre, sin PDF: queda Crear, Horarios y el burger
                  del sub-menú, que es el contenedor relative del panel
                  flotante. */}
              <div className="relative grid grid-cols-3 gap-2">
                <button type="button" onClick={() => runCalendarAction("create")} className="flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-[15px] bg-[#176BFF] text-[11px] font-semibold text-white"><Plus size={19} />Crear</button>
                <button
                  type="button"
                  onClick={() => runCalendarAction("toggle-times")}
                  aria-pressed={timesVisible}
                  className={`flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-[15px] text-[11px] font-semibold transition ${timesVisible ? "bg-[#176BFF] text-white" : "bg-slate-50 text-slate-700 dark:bg-white/[.06] dark:text-slate-200"}`}
                >
                  <Clock3 size={19} />Horarios
                </button>
                <button
                  type="button"
                  onClick={() => setDesktopMenuOpen((value) => !value)}
                  aria-label="Más acciones del calendario"
                  aria-expanded={desktopMenuOpen}
                  className={`flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-[15px] text-[11px] font-semibold transition ${desktopMenuOpen ? "bg-slate-200 text-slate-900 dark:bg-white/[.12] dark:text-white" : "bg-slate-50 text-slate-700 hover:bg-slate-100 dark:bg-white/[.06] dark:text-slate-200 dark:hover:bg-white/[.1]"}`}
                >
                  {desktopMenuOpen ? <X size={19} /> : <Menu size={19} />}
                  Más
                </button>
                {/* El sub-menú se abre encima de la fila, anclado a ella: así
                    crece hacia el hueco del calendario y no tapa ni el aviso de
                    zona ni el selector, que están más arriba en la columna. */}
                {desktopMenuOpen && (
                  <>
                    <button
                      type="button"
                      aria-label="Cerrar más acciones"
                      onClick={() => setDesktopMenuOpen(false)}
                      className="fixed inset-0 z-[35] cursor-default bg-black/20 lg:bg-transparent"
                    />
                    <section
                      aria-label="Más acciones del calendario"
                      className="absolute bottom-full left-0 right-0 z-[36] mb-2 max-h-[min(60vh,26rem)] overflow-y-auto rounded-[18px] border border-black/[.08] bg-white p-3 shadow-2xl dark:border-white/[.1] dark:bg-[#181B20]"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setDesktopMenuOpen(false);
                          runCalendarAction("download");
                        }}
                        className="flex w-full items-center gap-2.5 rounded-[12px] bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-700 dark:bg-white/[.06] dark:text-slate-200"
                      >
                        <Download size={16} />
                        Descargar PDF
                      </button>
                      <div className="mt-2">
                        <TimeZoneSelector
                          timeZonePreference={timeZonePreference}
                          baseIata={baseIata}
                          baseTimeZone={baseTimeZone}
                          displayTimeZone={displayTimeZone}
                          onTimeZoneChange={onTimeZoneChange}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDesktopMenuOpen(false);
                          onLogout?.();
                        }}
                        className="mt-3 flex w-full items-center gap-2.5 rounded-[12px] border-t border-black/[.07] px-3 py-3 text-xs font-semibold text-red-600 transition hover:bg-red-50 dark:border-white/[.08] dark:text-red-400 dark:hover:bg-red-950/30"
                      >
                        <LogOut size={16} />
                        Cerrar sesión
                      </button>
                    </section>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </aside>
    );
  }

  return (
    <>
      {/* En compacto, el hueco entre el calendario y la barra: una franja fina
          pegada a la barra. No resta alto útil porque va encima del padding
          inferior que el calendario ya dejaba libre. */}
      {avisoVisible && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 px-3 lg:hidden">
          <div className="mx-auto max-w-md">
            <TimeZoneNotice display={avisoZona} preference={timeZonePreference} />
          </div>
        </div>
      )}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-black/[.08] bg-white/90 px-3 pb-[max(8px,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-xl dark:border-white/[.08] dark:bg-[#101216]/90 lg:hidden">
        <div className="mx-auto grid max-w-md grid-cols-2 items-center">
          <button
            type="button"
            onClick={() => setCompactMenuOpen((value) => !value)}
            aria-label="Acciones del calendario"
            aria-expanded={compactMenuOpen}
            className="grid h-11 w-11 place-items-center justify-self-start rounded-[14px] transition hover:bg-black/[.05] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-white/[.07]"
          >
            <LaPrograMark compact />
          </button>
          <div className="justify-self-end">
            <ProfileMenuMark
              compact
              alert={hasSyncFailure}
              onOpenSummary={() => setActive("summary")}
              onOpenSettings={() => setActive("settings")}
              onOpenFriends={() => {
                setCompactMenuOpen(false);
                onOpenFriends?.();
              }}
              onLogout={onLogout}
              renderCompactTrigger={(open) => (
                <span className="relative grid h-11 w-11 place-items-center">
                  {open ? <X size={22} /> : <Menu size={23} />}
                  {hasSyncFailure && (
                    <AlertDot className="absolute right-2 top-2 h-2.5 w-2.5 ring-white dark:ring-[#101216]" />
                  )}
                </span>
              )}
            />
          </div>
        </div>
      </nav>
      {compactMenuOpen && <>
        <button type="button" aria-label="Cerrar acciones" onClick={() => setCompactMenuOpen(false)} className="fixed inset-0 z-[90] bg-black/25 backdrop-blur-[1px] lg:hidden" />
        <section
          role="dialog"
          aria-modal="true"
          aria-label="Acciones y uso horario"
          className="fixed left-1/2 top-1/2 z-[91] max-h-[min(88dvh,44rem)] w-[min(22rem,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[22px] border border-black/[.08] bg-white p-3 shadow-2xl dark:border-white/[.1] dark:bg-[#181B20] lg:hidden"
        >
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => {
                setCompactMenuOpen(false);
                setActive("calendar");
              }}
              className="flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-[15px] bg-slate-50 text-[11px] font-semibold text-slate-700 dark:bg-white/[.06] dark:text-slate-200"
            >
              <CalendarDays size={19} />Calendario
            </button>
            <button type="button" onClick={() => runCalendarAction("create")} className="flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-[15px] bg-[#176BFF] text-[11px] font-semibold text-white"><Plus size={19} />Crear</button>
            <button type="button" onClick={() => runCalendarAction("download")} className="flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-[15px] bg-slate-50 text-[11px] font-semibold text-slate-700 dark:bg-white/[.06] dark:text-slate-200"><Download size={19} />PDF</button>
            {active === "calendar" && (
              <button
                type="button"
                onClick={() => runCalendarAction("toggle-times")}
                aria-pressed={timesVisible}
                className={`flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-[15px] text-[11px] font-semibold transition ${timesVisible ? "bg-[#176BFF] text-white" : "bg-slate-50 text-slate-700 dark:bg-white/[.06] dark:text-slate-200"}`}
              >
                <Clock3 size={19} />Horarios
              </button>
            )}
          </div>
          {active === "calendar" && (
            <TimeZoneSelector
              timeZonePreference={timeZonePreference}
              baseIata={baseIata}
              baseTimeZone={baseTimeZone}
              displayTimeZone={displayTimeZone}
              onTimeZoneChange={onTimeZoneChange}
            />
          )}
        </section>
      </>}

    </>
  );
}
