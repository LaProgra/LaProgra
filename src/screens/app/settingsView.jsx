import { useState } from "react";
import {
  CalendarHeart,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  MapPin,
  Moon,
  Palette,
  RefreshCw,
  Sun,
  UserRound,
} from "lucide-react";
import { getAirportCity } from "../../importers";
import { Button, Input } from "../../components/shared";
import { saveProfile, setPublicCalendarPin } from "../../lib/scheduleService";
import { ACTIVITY_PALETTES } from "../../lib/activityColors";
import { ScheduleSettings } from "./scheduleSettings";
import { TimeZoneSelector } from "./appNav";

export function SettingsView({
  theme,
  setTheme,
  activityPalette = 0,
  onActivityPaletteChange,
  profile,
  setProfile,
  schedule,
  onAddSchedule,
  onDeleteSchedule,
  onSyncSchedule,
  userId,
  timeZonePreference,
  onTimeZoneChange,
  baseIata,
  showRestDayEvents,
  onToggleShowRestDayEvents,
  includeManualEventsInPdf,
  onToggleIncludeManualEventsInPdf,
  onDeleteAccount,
  onOpenFreeDays,
  syncFailure = null,
  onRetrySync,
}) {
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState("");
  const [paletteError, setPaletteError] = useState("");
  const [savingPalette, setSavingPalette] = useState(false);
  const [editing, setEditing] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState(false);
  const [username, setUsername] = useState(profile.username);
  const [base, setBase] = useState(profile.base);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [publicPin, setPublicPin] = useState("");
  const [publicError, setPublicError] = useState("");
  const [editingPublicPin, setEditingPublicPin] = useState(false);
  const restDayToggleLabel = "¿Mostrar días libres?";

  const save = async () => {
    if (!username.trim() || base.trim().length !== 3) return;
    const normalized = base.trim().toUpperCase();
    const nextProfile = {
      ...profile,
      username: username.trim().toLowerCase(),
      base: normalized,
      baseCity: getAirportCity(normalized),
    };
    try {
      if (userId) await saveProfile(userId, nextProfile);
      setProfile(nextProfile);
      setPublicError("");
    } catch (error) {
      setPublicError(error.message);
      return;
    }
    setEditing(false);
  };

  const changeActivityPalette = async (direction) => {
    if (savingPalette) return;
    const paletteCount = ACTIVITY_PALETTES.length;
    const nextPalette = (activityPalette + direction + paletteCount) % paletteCount;
    setPaletteError("");
    setSavingPalette(true);
    try {
      await onActivityPaletteChange?.(nextPalette);
    } catch (error) {
      setPaletteError(error.message || "No se pudo guardar la paleta.");
    } finally {
      setSavingPalette(false);
    }
  };

  const handlePaletteKeyDown = (event) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      void changeActivityPalette(event.key === "ArrowLeft" ? -1 : 1);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-5 sm:px-6 lg:px-8 lg:pb-8">
      <header className="mb-6 rounded-[20px] border border-black/[.06] bg-white p-5 dark:border-white/[.08] dark:bg-[#14171A] sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-[.16em] text-slate-400">
          Preferencias de la cuenta
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-[-0.04em] sm:text-3xl">
          Ajustes
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          Personaliza tu experiencia en LaProgra.
        </p>
      </header>
      {syncFailure && (
        <section
          role="alert"
          className="mt-6 overflow-hidden rounded-[20px] border border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-950/25"
        >
          <div className="flex items-start gap-4 p-5">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-red-100 text-red-600 dark:bg-red-950/60 dark:text-red-400">
              <CircleAlert size={19} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-red-900 dark:text-red-200">
                La programación no se ha podido actualizar sola
              </p>
              <p className="mt-1 text-sm text-red-800 dark:text-red-300">
                {syncFailure.message}
              </p>
              {syncFailure.failedAt && (
                <p className="mt-1 text-xs text-red-700/80 dark:text-red-400/80">
                  Último intento:{" "}
                  {new Intl.DateTimeFormat("es-ES", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(syncFailure.failedAt))}
                </p>
              )}
              {retryError && (
                <p className="mt-2 text-xs font-medium text-red-800 dark:text-red-300">
                  {retryError}
                </p>
              )}
            </div>
            {onRetrySync && (
              <Button
                variant="secondary"
                disabled={retrying}
                onClick={async () => {
                  setRetrying(true);
                  setRetryError("");
                  try {
                    await onRetrySync();
                  } catch (error) {
                    setRetryError(
                      error instanceof Error
                        ? error.message
                        : "No se ha podido reimportar. Prueba desde Programación.",
                    );
                  } finally {
                    setRetrying(false);
                  }
                }}
              >
                <RefreshCw
                  size={16}
                  className={retrying ? "animate-spin" : ""}
                />
                {retrying ? "Reintentando…" : "Reintentar"}
              </Button>
            )}
          </div>
        </section>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <div>
            <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Cuenta
            </h2>
            <section className="overflow-hidden rounded-[20px] border border-black/[.06] bg-white dark:border-white/[.07] dark:bg-[#14171A]">
              {!editing ? (
                <div className="flex items-center gap-4 p-5">
                  <div className="grid h-12 w-12 place-items-center rounded-full bg-gradient-to-br from-blue-400 to-indigo-600 font-bold text-white">
                    {profile.username.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      @{profile.username}
                    </p>
                    <p className="text-sm text-slate-500">
                      {profile.airline} · {profile.baseCity || profile.base} (
                      {profile.base})
                    </p>
                  </div>
                  <Button variant="ghost" onClick={() => setEditing(true)}>
                    Editar
                  </Button>
                </div>
              ) : (
                <div className="space-y-4 p-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="Nombre de usuario"
                      icon={UserRound}
                      value={username}
                      onChange={(event) =>
                        setUsername(
                          event.target.value.replace(/\s/g, "").toLowerCase(),
                        )
                      }
                    />
                    <Input
                      label="Base"
                      icon={MapPin}
                      value={base}
                      maxLength={3}
                      onChange={(event) =>
                        setBase(
                          event.target.value
                            .toUpperCase()
                            .replace(/[^A-Z]/g, ""),
                        )
                      }
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" onClick={() => setEditing(false)}>
                      Cancelar
                    </Button>
                    <Button
                      onClick={save}
                      disabled={
                        !/^[a-z0-9_-]{3,30}$/.test(username.trim()) ||
                        base.length !== 3
                      }
                    >
                      Guardar
                    </Button>
                  </div>
                </div>
              )}
            </section>
          </div>
          <div>
            <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Apariencia
            </h2>
            <section className="overflow-hidden rounded-[20px] border border-black/[.06] bg-white dark:border-white/[.07] dark:bg-[#14171A]">
              <div className="flex items-center gap-4 p-5">
                <div className="grid h-10 w-10 place-items-center rounded-xl bg-slate-100 dark:bg-white/[.07]">
                  {theme === "dark" ? <Moon size={19} /> : <Sun size={19} />}
                </div>
                <div className="flex-1">
                  <p className="text-sm font-semibold">Modo de color</p>
                </div>
                <div className="flex rounded-[10px] bg-slate-100 p-1 dark:bg-white/[.06]">
                  {["light", "dark"].map((colorTheme) => (
                    <button
                      key={colorTheme}
                      onClick={() => setTheme(colorTheme)}
                      className={`grid h-8 w-9 place-items-center rounded-[7px] ${theme === colorTheme ? "bg-white shadow-sm dark:bg-white/15" : "text-slate-400"}`}
                      aria-label={
                        colorTheme === "light" ? "Modo claro" : "Modo oscuro"
                      }
                    >
                      {colorTheme === "light" ? (
                        <Sun size={15} />
                      ) : (
                        <Moon size={15} />
                      )}
                    </button>
                  ))}
                </div>
              </div>
              <div className="border-t border-black/[.06] p-5 dark:border-white/[.07]">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex items-start gap-3">
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 dark:bg-white/[.07]">
                      <Palette size={18} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">Colores de actividades</p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Elige la paleta para tus actividades cuando las ves sin amistades.
                      </p>
                    </div>
                  </div>
                  <div
                    role="group"
                    aria-label="Selector de paleta de actividades"
                    onKeyDown={handlePaletteKeyDown}
                    className="mt-4 inline-flex items-center gap-1 rounded-full border border-black/[.07] bg-slate-50/80 p-1 dark:border-white/[.1] dark:bg-white/[.035] lg:mt-0"
                  >
                    <button
                      type="button"
                      aria-label="Paleta anterior"
                      disabled={savingPalette}
                      onClick={() => void changeActivityPalette(-1)}
                      className="grid h-8 w-8 place-items-center rounded-full text-slate-500 transition hover:bg-white hover:text-slate-900 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-wait disabled:opacity-50 dark:text-slate-400 dark:hover:bg-white/[.08] dark:hover:text-white"
                    >
                      <ChevronLeft size={17} aria-hidden="true" />
                    </button>
                    <span
                      role="img"
                      aria-label="Colores de la selección actual"
                      className="flex items-center gap-1.5 px-1.5"
                    >
                      {(ACTIVITY_PALETTES[activityPalette] || ACTIVITY_PALETTES[0]).colors.map((color) => (
                        <span
                          key={color}
                          aria-hidden="true"
                          className="h-3.5 w-3.5 rounded-full border border-black/10 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.16)]"
                          style={{ backgroundColor: color }}
                        />
                      ))}
                    </span>
                    <button
                      type="button"
                      aria-label="Paleta siguiente"
                      disabled={savingPalette}
                      onClick={() => void changeActivityPalette(1)}
                      className="grid h-8 w-8 place-items-center rounded-full text-slate-500 transition hover:bg-white hover:text-slate-900 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-wait disabled:opacity-50 dark:text-slate-400 dark:hover:bg-white/[.08] dark:hover:text-white"
                    >
                      <ChevronRight size={17} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                {paletteError && <p role="alert" className="mt-2 text-xs text-red-600">{paletteError}</p>}
              </div>
            </section>
          </div>
          <div>
            <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Uso horario
            </h2>
            <section className="overflow-hidden rounded-[20px] border border-black/[.06] bg-white p-3 dark:border-white/[.07] dark:bg-[#14171A]">
              <TimeZoneSelector
                timeZonePreference={timeZonePreference}
                baseIata={baseIata}
                onTimeZoneChange={onTimeZoneChange}
              />
            </section>
          </div>
          <div>
            <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Preferencias
            </h2>
            <section className="overflow-hidden rounded-[20px] border border-black/[.06] bg-white dark:border-white/[.07] dark:bg-[#14171A]">
              <div className="flex items-center gap-4 p-5">
                <div className="flex-1">
                  <p className="text-sm font-semibold">{restDayToggleLabel}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showRestDayEvents}
                  aria-label={restDayToggleLabel}
                  onClick={() => onToggleShowRestDayEvents(!showRestDayEvents)}
                  className={`flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#14171A] ${showRestDayEvents ? "bg-blue-600" : "bg-slate-200 dark:bg-white/10"}`}
                >
                  <span
                    className={`grid h-6 w-6 place-items-center rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,.25)] transition-transform duration-200 ease-out ${showRestDayEvents ? "translate-x-5" : "translate-x-0"}`}
                  >
                    <Check
                      size={13}
                      strokeWidth={3}
                      className={`text-blue-600 transition-opacity duration-150 ${showRestDayEvents ? "opacity-100" : "opacity-0"}`}
                    />
                  </span>
                </button>
              </div>
              <div className="flex items-center gap-4 border-t border-black/[.06] p-5 dark:border-white/[.07]">
                <div className="flex-1">
                  <p className="text-sm font-semibold">
                    Incluir eventos manuales en el PDF
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={includeManualEventsInPdf}
                  onClick={() =>
                    onToggleIncludeManualEventsInPdf(!includeManualEventsInPdf)
                  }
                  className={`flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 ${includeManualEventsInPdf ? "bg-blue-600" : "bg-slate-200 dark:bg-white/10"}`}
                >
                  <span
                    className={`grid h-6 w-6 place-items-center rounded-full bg-white shadow transition-transform ${includeManualEventsInPdf ? "translate-x-5" : ""}`}
                  >
                    <Check
                      size={13}
                      className={
                        includeManualEventsInPdf ? "text-blue-600" : "opacity-0"
                      }
                    />
                  </span>
                </button>
              </div>
            </section>
          </div>
        </div>
        <div className="space-y-5">
          <div>
            <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Compartir
            </h2>
            <section className="overflow-hidden rounded-[20px] border border-black/[.06] bg-white dark:border-white/[.07] dark:bg-[#14171A]">
              <div className="space-y-3 p-5">
                <label className="flex items-center justify-between gap-4 text-sm font-semibold">
                  Activar enlace
                  <button
                    type="button"
                    role="switch"
                    aria-checked={profile.publicCalendarEnabled === true}
                    onClick={async () => {
                      const enabled = profile.publicCalendarEnabled !== true;
                      const next = {
                        ...profile,
                        publicCalendarEnabled: enabled,
                      };
                      try {
                        await saveProfile(userId, next);
                        setProfile(next);
                        setPublicError("");
                      } catch (error) {
                        setPublicError(error.message);
                      }
                    }}
                    className={`flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors ${profile.publicCalendarEnabled ? "bg-blue-600" : "bg-slate-200 dark:bg-white/10"}`}
                  >
                    <span
                      className={`grid h-6 w-6 place-items-center rounded-full bg-white shadow transition-transform ${profile.publicCalendarEnabled ? "translate-x-5" : "translate-x-0"}`}
                    >
                      <Check
                        size={13}
                        className={
                          profile.publicCalendarEnabled
                            ? "text-blue-600"
                            : "opacity-0"
                        }
                      />
                    </span>
                  </button>
                </label>
                {profile.publicCalendarEnabled &&
                  !profile.hasPublicCalendarPin && (
                    <p className="text-sm text-slate-500">
                      Crea un PIN de 8 dígitos para tu calendario público. Los
                      PIN de 4 dígitos han dejado de valer: son 10.000
                      combinaciones y se adivinaban en segundos.
                    </p>
                  )}
                {profile.publicCalendarEnabled &&
                  (!profile.hasPublicCalendarPin || editingPublicPin) && (
                    <div className="flex gap-2">
                      <input
                        inputMode="numeric"
                        autoComplete="new-password"
                        maxLength={8}
                        value={publicPin}
                        onChange={(event) =>
                          setPublicPin(event.target.value.replace(/\D/g, ""))
                        }
                        placeholder={
                          profile.hasPublicCalendarPin
                            ? "Cambiar PIN"
                            : "PIN de 8 dígitos"
                        }
                        className="min-h-11 flex-1 rounded-[12px] border border-black/10 bg-transparent px-3 dark:border-white/10"
                      />
                      <Button
                        disabled={publicPin.length !== 8}
                        onClick={async () => {
                          try {
                            await setPublicCalendarPin(publicPin);
                            const next = {
                              ...profile,
                              hasPublicCalendarPin: true,
                            };
                            setProfile(next);
                            setPublicPin("");
                            setEditingPublicPin(false);
                            setPublicError("");
                          } catch (error) {
                            setPublicError(error.message);
                          }
                        }}
                      >
                        Guardar PIN
                      </Button>
                    </div>
                  )}
                {profile.publicCalendarEnabled &&
                  profile.hasPublicCalendarPin &&
                  !editingPublicPin && (
                    <Button
                      variant="ghost"
                      onClick={() => setEditingPublicPin(true)}
                    >
                      Cambiar PIN
                    </Button>
                  )}
                {profile.publicCalendarEnabled &&
                  profile.hasPublicCalendarPin && (
                    <p className="text-sm text-slate-500">
                      Comparte el calendario mediante este enlace.
                    </p>
                  )}
                {profile.publicCalendarEnabled &&
                  profile.hasPublicCalendarPin && (
                    <a
                      href={`${window.location.origin}/user/${profile.username}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block break-all text-xs text-blue-600 underline hover:text-blue-700"
                    >
                      {window.location.origin}/user/{profile.username}
                    </a>
                  )}
                {publicError && (
                  <p className="text-sm text-red-600">{publicError}</p>
                )}
              </div>
            </section>
          </div>
          <div>
            <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Días libres
            </h2>
            <section className="overflow-hidden rounded-[20px] border border-black/[.06] bg-white dark:border-white/[.07] dark:bg-[#14171A]">
              <div className="flex items-center gap-4 p-5">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400">
                  <CalendarHeart size={19} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">Cómo se cuentan</p>
                  <p className="text-xs text-slate-500">
                    Revisa qué días cuentan como libres y marca las etiquetas
                    que tu aerolínea usa para el descanso.
                  </p>
                </div>
                <Button
                  variant="secondary"
                  onClick={onOpenFreeDays}
                  disabled={!onOpenFreeDays}
                >
                  Ver
                </Button>
              </div>
            </section>
          </div>
          <ScheduleSettings
            airline={profile.airline}
            schedule={schedule}
            onAddSchedule={onAddSchedule}
            onDeleteSchedule={onDeleteSchedule}
            onSyncSchedule={onSyncSchedule}
            userId={userId}
          />
          <Button
            variant="ghost"
            onClick={() => {
              setDeleteError("");
              setDeleteConfirmation(true);
            }}
            disabled={deleting}
            className="w-full rounded-[16px] border border-red-200 bg-red-50/50 text-red-600 dark:border-red-900/40 dark:bg-red-950/20 dark:text-red-400"
          >
            <CircleAlert size={17} />
            Eliminar cuenta
          </Button>
        </div>
      </div>
      {deleteConfirmation && (
        <>
          <button
            onClick={() => setDeleteConfirmation(false)}
            className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[2px]"
            aria-label="Cerrar confirmación"
          />
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-x-5 top-1/2 z-50 mx-auto max-w-md -translate-y-1/2 rounded-[22px] border border-black/[.08] bg-white p-6 shadow-2xl dark:border-white/[.08] dark:bg-[#181B20]"
          >
            <h2 className="text-xl font-semibold">
              ¿Estás seguro de eliminar tu cuenta en LaProgra?
            </h2>
            {deleteError && (
              <p
                role="alert"
                className="mt-3 text-sm text-red-600 dark:text-red-400"
              >
                {deleteError}
              </p>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <Button
                variant="ghost"
                onClick={() => setDeleteConfirmation(false)}
                disabled={deleting}
              >
                Cancelar
              </Button>
              <Button
                variant="danger"
                disabled={deleting}
                onClick={async () => {
                  setDeleting(true);
                  setDeleteError("");
                  try {
                    await onDeleteAccount();
                    setDeleteConfirmation(false);
                  } catch (error) {
                    setDeleteError(
                      error.message || "No se ha podido eliminar la cuenta.",
                    );
                  } finally {
                    setDeleting(false);
                  }
                }}
              >
                {deleting ? "Eliminando..." : "Aceptar"}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
