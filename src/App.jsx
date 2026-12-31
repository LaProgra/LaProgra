import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getAirportCity, getAirportTimeZone } from "./importers";
import { Login, Onboarding } from "./screens/auth";
import {
  AppNav,
  CalendarView,
  FriendsPanel,
  SettingsView,
} from "./screens/appViews";

// El resumen es la única pantalla que arrastra leaflet y react-leaflet: se
// carga la primera vez que se abre y no viaja con el resto de la app.
const SummaryView = lazy(() =>
  import("./screens/app/summaryView").then((module) => ({ default: module.SummaryView })),
);
import { supabase } from "./lib/supabaseClient";
import {
  loadFriendships,
  loadProfile,
  loadScheduleEvents,
  loadSyncFailure,
  clearSyncFailure,
  loadRestCodes,
  addRestCode,
  removeRestCode,
  loadSwiftairCalendarSource,
  deleteScheduleMonth,
  saveAdditionalScheduleEvents,
  saveManualEvent,
  updateManualEvent as updateManualEventService,
  deleteManualEvent as deleteManualEventService,
  saveProfile,
  syncSwiftairSchedule,
  deleteAccount as deleteAccountService,
} from "./lib/scheduleService";
import { useFriendSchedules, useSharedMatches } from "./lib/useFriendSchedules";
import {
  buildColorFor,
  effectiveFriendIds,
  visiblePeople,
} from "./lib/matchPeople";
import { getDisplayTimeZone } from "./lib/timeZone";
import { getCalendarGridMonths } from "./lib/matchCalendar";
import { readThemePreference, writeThemePreference } from "./lib/themePreference";
import { PublicCalendar } from "./screens/publicCalendar";
import { FreeDaysView } from "./screens/app/freeDaysView";
import { PwaInstallPrompt } from "./components/PwaInstallPrompt";

export default function App() {
  const publicUsername =
    typeof window !== "undefined" &&
    window.location.pathname.match(/^\/user\/([^/]+)\/?$/)?.[1];
  if (publicUsername)
    return <PublicCalendar username={decodeURIComponent(publicUsername)} />;
  const [session, setSession] = useState(null);
  const [screen, setScreen] = useState("loading");
  const [hydrationError, setHydrationError] = useState("");
  const hydrationRequest = useRef(0);
  const [passwordRecovery, setPasswordRecovery] = useState(
    () =>
      typeof window !== "undefined" &&
      window.location.hash.includes("type=recovery"),
  );
  const [theme, setTheme] = useState(readThemePreference);
  useEffect(() => {
    writeThemePreference(theme);
  }, [theme]);
  const [profile, setProfile] = useState({
    airline: "Iberia",
    base: "MAD",
    baseCity: getAirportCity("MAD"),
    username: "pedro",
    displayTimeZone: "base",
    activityPalette: 0,
    friendActivityColors: {},
  });
  const [schedule, setSchedule] = useState({});
  const [schedulePeriod, setSchedulePeriod] = useState(() => {
    const now = new Date();
    return { month: now.getMonth() + 1, year: now.getFullYear() };
  });
  const [showSlabTimes, setShowSlabTimes] = useState(false);
  const [showRestDayEvents, setShowRestDayEvents] = useState(false);
  const [active, setActive] = useState("calendar");
  // El calendario tiene dos lecturas: las actividades de cada uno y las
  // coincidencias. El estado vive aquí para conservar la lectura elegida al
  // abrir otra pantalla y volver al mes.
  const [showMatches, setShowMatches] = useState(false);
  // Amigos se abre como modal sobre la vista que estabas usando, sin cambiar
  // de pantalla ni perder el mes.
  const [friendsOpen, setFriendsOpen] = useState(false);
  useEffect(() => {
    if (!friendsOpen || typeof document === "undefined") return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [friendsOpen]);
  // `[]` = selección inicial: solo las actividades propias.
  const [matchFriendIds, setMatchFriendIds] = useState([]);
  // Último fallo de la sincronización automática (la del cron, sin nadie
  // mirando). Si existe, la app lo señala en el logo y en Ajustes.
  const [syncFailure, setSyncFailure] = useState(null);
  // Etiquetas que el usuario ha marcado como descanso (ver freeDaysView).
  // Se cargan con la app porque el resumen las necesita para contar los días
  // libres del mismo modo que la pantalla de detalle.
  const [restCodes, setRestCodes] = useState(() => new Set());

  const hydrate = async (userId) => {
    const requestId = ++hydrationRequest.current;
    setHydrationError("");
    try {
      const profileRow = await loadProfile(userId);
      if (requestId !== hydrationRequest.current) return;
      if (!profileRow) {
        setScreen("onboarding");
        return;
      }
      setProfile({
        airline: profileRow.airline,
        base: profileRow.base,
        baseCity: profileRow.base_city,
        username: profileRow.username,
        displayTimeZone: profileRow.display_time_zone || "base",
        includeManualEventsInPdf:
          profileRow.include_manual_events_in_pdf !== false,
        publicCalendarEnabled: profileRow.public_calendar_enabled === true,
        hasPublicCalendarPin: profileRow.hasPublicCalendarPin === true,
        showRestDayEvents: profileRow.show_rest_day_events === true,
        activityPalette: profileRow.activityPalette,
        friendActivityColors: profileRow.friendActivityColors,
      });
      setShowRestDayEvents(profileRow.show_rest_day_events === true);
      const { events } = await loadScheduleEvents(userId);
      if (requestId !== hydrationRequest.current) return;
      setSchedule(events);
      // Ninguna de las dos cosas puede impedir abrir la app.
      loadRestCodes()
        .then((codes) => {
          if (requestId === hydrationRequest.current) setRestCodes(codes);
        })
        .catch((error) => console.error("No se pudieron cargar las etiquetas de descanso", error));
      loadSyncFailure(userId)
        .then((failure) => {
          if (requestId === hydrationRequest.current) setSyncFailure(failure);
        })
        .catch((error) => console.error("No se pudo leer el estado de la sincronización", error));
      setScreen("app");
    } catch (error) {
      if (requestId !== hydrationRequest.current) return;
      const isFutureJwt =
        error?.code === "PGRST303" ||
        String(error?.message || "").toLowerCase().includes("jwt issued at future");
      if (isFutureJwt) {
        // The persisted access token was created in the future. Remove it locally
        // so the next login obtains a token based on the current device time.
        await supabase.auth.signOut({ scope: "local" });
        setSession(null);
        setPasswordRecovery(false);
        setHydrationError(
          "Tu sesión había caducado por un desfase de hora. Inicia sesión de nuevo.",
        );
      } else {
        setHydrationError(
          "No se han podido cargar tus datos. Comprueba tu conexión e inténtalo de nuevo.",
        );
      }
      setScreen("login");
    }
  };

  useEffect(() => {
    let recoveryDetected = passwordRecovery;
    const { data: subscription } = supabase.auth.onAuthStateChange(
      (event, newSession) => {
        if (event === "PASSWORD_RECOVERY") {
          recoveryDetected = true;
          setPasswordRecovery(true);
          setSession(newSession);
          setScreen("login");
          return;
        }

        setSession(newSession);
        if (newSession) {
          if (recoveryDetected) {
            setScreen("login");
            return;
          }
          void hydrate(newSession.user.id);
        } else {
          recoveryDetected = false;
          setPasswordRecovery(false);
          setScreen("login");
        }
      },
    );

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (data.session && !recoveryDetected) void hydrate(data.session.user.id);
      else if (recoveryDetected) setScreen("login");
      else setScreen("login");
    });
    return () => subscription.subscription.unsubscribe();
  }, [passwordRecovery]);

  const logout = () => supabase.auth.signOut();
  const deleteAccount = async () => {
    await deleteAccountService();
    setProfile({
      airline: "Iberia",
      base: "MAD",
      baseCity: getAirportCity("MAD"),
      username: "pedro",
      displayTimeZone: "base",
      includeManualEventsInPdf: true,
      activityPalette: 0,
      friendActivityColors: {},
    });
    setSchedule({});
    await supabase.auth.signOut();
  };
  const updateDisplayTimeZone = async (displayTimeZone) => {
    const nextProfile = { ...profile, displayTimeZone };
    setProfile(nextProfile);
    try {
      if (session?.user?.id) {
        await saveProfile(session.user.id, nextProfile);
      }
    } catch (error) {
      setProfile(profile);
      throw error;
    }
  };
  const updateActivityPalette = async (activityPalette) => {
    const nextProfile = { ...profile, activityPalette };
    setProfile(nextProfile);
    try {
      if (session?.user?.id) await saveProfile(session.user.id, nextProfile);
    } catch (error) {
      setProfile(profile);
      throw error;
    }
  };
  const updateFriendActivityColor = async (friendId, color) => {
    const friendActivityColors = { ...(profile.friendActivityColors || {}) };
    if (color) friendActivityColors[friendId] = color;
    else delete friendActivityColors[friendId];
    const nextProfile = { ...profile, friendActivityColors };
    setProfile(nextProfile);
    try {
      if (session?.user?.id) await saveProfile(session.user.id, nextProfile);
    } catch (error) {
      setProfile(profile);
      throw error;
    }
  };
  const addSchedule = async (newEvents, period) => {
    if (session?.user?.id) {
      await saveAdditionalScheduleEvents(session.user.id, newEvents);
    }
    const importedPeriods = new Set(
      Object.values(newEvents)
        .flat()
        .map((event) => `${event.year}-${event.month}`),
    );
    setSchedule((currentSchedule) => {
      const merged = {};
      Object.entries(currentSchedule).forEach(([day, events]) => {
        const retainedEvents = events.filter(
          (event) => !importedPeriods.has(`${event.year}-${event.month}`),
        );
        if (retainedEvents.length) merged[day] = retainedEvents;
      });
      Object.entries(newEvents).forEach(([day, events]) => {
        merged[day] = [...(merged[day] || []), ...events];
      });
      return merged;
    });
    if (period) setSchedulePeriod(period);
  };
  const updateShowRestDayEvents = async (value) => {
    const nextProfile = { ...profile, showRestDayEvents: value };
    setShowRestDayEvents(value);
    setProfile(nextProfile);
    try {
      if (session?.user?.id) await saveProfile(session.user.id, nextProfile);
    } catch (error) {
      setShowRestDayEvents(profile.showRestDayEvents === true);
      setProfile(profile);
      throw error;
    }
  };
  // Cualquier evento manual (el del calendario y el día marcado como trabajado)
  // pasa por aquí: se guarda y se añade al estado local sin recargar nada.
  const addManualEvent = async (event) => {
    const saved = await saveManualEvent(session.user.id, event);
    setSchedule((current) => ({
      ...current,
      [saved.day]: [...(current[saved.day] || []), saved],
    }));
    setSchedulePeriod({ month: saved.month, year: saved.year });
  };
  const updateManualEvent = async (event) => {
    if (!session?.user?.id) throw new Error("Sesión no válida.");
    const saved = await updateManualEventService(session.user.id, event);
    setSchedule((current) => {
      const next = Object.fromEntries(
        Object.entries(current).map(([day, events]) => [
          day,
          events.filter((item) => item.id !== saved.id),
        ]),
      );
      next[saved.day] = [...(next[saved.day] || []), saved].sort((a, b) => {
        const startA = a.startsAt ? new Date(a.startsAt).getTime() : 0;
        const startB = b.startsAt ? new Date(b.startsAt).getTime() : 0;
        return startA - startB;
      });
      return next;
    });
    setSchedulePeriod({ month: saved.month, year: saved.year });
  };
  const removeManualEvent = async (event) => {
    if (!session?.user?.id) throw new Error("Sesión no válida.");
    await deleteManualEventService(session.user.id, event.id);
    setSchedule((current) =>
      Object.fromEntries(
        Object.entries(current)
          .map(([day, events]) => [day, events.filter((item) => item.id !== event.id)])
          .filter(([, events]) => events.length),
      ),
    );
  };
  const syncSchedule = async (webcalUrl) => {
    if (!session?.user?.id) {
      throw new Error("Sesión no válida.");
    }
    const result = await syncSwiftairSchedule(webcalUrl);
    // Si la reimportación va bien, el aviso del cron deja de tener sentido:
    // el usuario acaba de comprobar que el enlace funciona.
    if (syncFailure) {
      clearSyncFailure(session.user.id)
        .then(() => setSyncFailure(null))
        .catch((error) => console.error("No se pudo limpiar el aviso de sincronización", error));
    }
    // La sincronización solo reemplaza los eventos futuros en la base de
    // datos, así que el estado local se recarga desde ahí (fuente de verdad).
    const { events } = await loadScheduleEvents(session.user.id);
    setSchedule(events);
    return result;
  };
  // Marca o desmarca una etiqueta como descanso y actualiza el estado local
  // sin recargar: el cálculo de días libres se recalcula solo.
  const toggleRestCode = async (label, esDescanso) => {
    const normalized = String(label || "").trim().toUpperCase();
    if (!normalized) return;
    // Si falla se deja escapar el error: la pantalla lo enseña y el estado
    // local no cambia, así que lo que se ve siempre coincide con lo guardado.
    if (esDescanso) await addRestCode(normalized);
    else await removeRestCode(normalized);
    setRestCodes((current) => {
      const next = new Set(current);
      if (esDescanso) next.add(normalized);
      else next.delete(normalized);
      return next;
    });
  };

  const deleteSchedule = async ({ month, year }) => {
    if (session?.user?.id) {
      await deleteScheduleMonth(session.user.id, month, year);
    }
    const nextPeriod = Object.values(schedule)
      .flat()
      .find(
        (event) =>
          event.month &&
          event.year &&
          (event.month !== month || event.year !== year),
      );
    setSchedule((currentSchedule) =>
      Object.fromEntries(
        Object.entries(currentSchedule)
          .map(([day, events]) => [
            day,
            events.filter(
              (event) => event.month !== month || event.year !== year,
            ),
          ])
          .filter(([, events]) => events.length),
      ),
    );
    if (
      schedulePeriod.month === month &&
      schedulePeriod.year === year &&
      nextPeriod
    ) {
      setSchedulePeriod({ month: nextPeriod.month, year: nextPeriod.year });
    }
  };
  const baseTimeZone = getAirportTimeZone(profile.base);

  /* Las amistades, para el calendario.
   *
   * Sin elección se mira a todas: el calendario tiene que enseñar
   * coincidencias al abrirlo, no después de configurarlo. En cuanto hay dos,
   * el selector de la cabecera deja elegir a quién. */
  const [friends, setFriends] = useState([]);
  /* Se vuelve a llamar cuando Amigos cambia algo: aceptar una solicitud o
   * borrar a alguien tiene que llegar al calendario sin recargar la página. */
  const [friendsVersion, setFriendsVersion] = useState(0);
  const refreshFriends = useCallback(() => setFriendsVersion((v) => v + 1), []);
  useEffect(() => {
    let cancelled = false;
    loadFriendships()
      .then((network) => {
        if (!cancelled) setFriends(network.friends || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [friendsVersion]);

  /* A quién se mira. La elección vive aquí para que el conmutador de la
   * cabecera y el selector muevan lo mismo, y para que no se pierda al cambiar
   * de pestaña. */
  const matchFriendIdsEfectivos = useMemo(
    () => effectiveFriendIds(matchFriendIds, friends),
    [matchFriendIds, friends],
  );

  const matchPeriods = useMemo(
    () => getCalendarGridMonths(schedulePeriod.month, schedulePeriod.year),
    [schedulePeriod.month, schedulePeriod.year],
  );
  const {
    scheduleUsers: matchScheduleUsers,
    loading: matchScheduleLoading,
  } = useFriendSchedules({
    friendIds: matchFriendIdsEfectivos,
    month: schedulePeriod.month,
    year: schedulePeriod.year,
    periods: matchPeriods,
  });

  // La zona en la que se pinta el calendario. Va antes de las coincidencias
  // porque la del mes depende de ella: declararla después la dejaba en el aire.
  const displayTimeZone = getDisplayTimeZone(
    profile.displayTimeZone,
    baseTimeZone,
  );

  const myEvents = useMemo(() => Object.values(schedule || {}).flat(), [schedule]);

  /* Las amistades elegidas entran en la rejilla de «Actividades» con sus
   * turnos, cada una con su color: así se ve por qué ese día coincidís (o no)
   * sin cambiar de pantalla. */
  const visibleFriendIds = matchFriendIdsEfectivos;
  const calendarioAmigos = useMemo(
    () => visiblePeople([], matchScheduleUsers, visibleFriendIds),
    [matchScheduleUsers, visibleFriendIds],
  );
  const amistadesSeleccionadas = useMemo(
    () => calendarioAmigos.filter((persona) => persona.id !== "me"),
    [calendarioAmigos],
  );
  const matchColorFor = useMemo(
    () => buildColorFor([{ id: "me" }, ...friends], profile.friendActivityColors),
    [friends, profile.friendActivityColors],
  );

  /* Las coincidencias se calculan **solo con las amistades elegidas**.
   *
   * Calcular con todo el grupo y esconder después no equivale: si un café es
   * de tres y escondes a uno, el café desaparece entero o sigue diciendo que
   * estaba. «Coincidir con Ana» significa comparar tu agenda con la de Ana, y
   * eso es exactamente lo que se calcula aquí. */
  const { groups: matchGroups } = useSharedMatches({
    myEvents,
    scheduleUsers: amistadesSeleccionadas,
    periods: matchPeriods,
    month: schedulePeriod.month,
    year: schedulePeriod.year,
    baseIata: profile.base,
    timeZone: displayTimeZone,
    restCodes,
  });

  const navigateFromFriends = (screenId) => {
    setFriendsOpen(false);
    setActive(screenId);
  };

  return (
    <div
      className={theme === "dark" ? "dark" : ""}
      style={{
        fontFamily:
          "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', sans-serif",
      }}
    >
      <style>{`:root { color-scheme: light; } .dark { color-scheme: dark; } * { box-sizing: border-box; } button, input, select { font: inherit; } ::selection { background: rgba(23,107,255,.22); } @media (prefers-reduced-motion: reduce) { *, *::before, *::after { scroll-behavior: auto !important; animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; } }`}</style>
      {screen === "loading" && (
        <div className="min-h-screen bg-[#F5F6F8] dark:bg-[#090B10]" />
      )}{" "}
      {screen === "login" && (
        <>
          {hydrationError && (
            <div className="fixed inset-x-0 top-0 z-50 bg-amber-100 px-4 py-3 text-center text-sm text-amber-950">
              {hydrationError}
            </div>
          )}
          <Login
            onContinue={() => {}}
            initialMode={passwordRecovery ? "updatePassword" : "signIn"}
            theme={theme}
            setTheme={setTheme}
          />
        </>
      )}{" "}
      {screen === "onboarding" && (
        <Onboarding
          userId={session?.user?.id}
          onFinish={() => setScreen("app")}
          setProfile={setProfile}
          setSchedule={setSchedule}
          setSchedulePeriod={setSchedulePeriod}
        />
      )}{" "}
      {screen === "app" && (
        <div className={`${active === "calendar" ? "h-[100dvh] overflow-hidden" : "min-h-screen"} bg-[#F5F6F8] text-slate-950 dark:bg-[#090B10] dark:text-white`}>
          <AppNav
            active={friendsOpen ? "compare" : active}
            setActive={navigateFromFriends}
            desktop
            timeZonePreference={profile.displayTimeZone}
            baseIata={profile.base}
            baseTimeZone={baseTimeZone}
            displayTimeZone={displayTimeZone}
            onTimeZoneChange={updateDisplayTimeZone}
            onLogout={logout}
            syncFailure={syncFailure}
            onOpenFriends={() => setFriendsOpen(true)}
          />
          <main className={`${active === "calendar" ? "h-full min-h-0 overflow-hidden" : ""} lg:pl-[236px]`}>
            {active === "calendar" && (
              <CalendarView
                theme={theme}
                profile={profile}
                schedule={{ events: schedule, period: schedulePeriod }}
                showSlabTimes={showSlabTimes}
                showRestDayEvents={showRestDayEvents}
                restCodes={restCodes}
                timeZone={displayTimeZone}
                timeZonePreference={profile.displayTimeZone}
                includeManualEventsInPdf={
                  profile.includeManualEventsInPdf !== false
                }
                onToggleSlabTimes={() =>
                  setShowSlabTimes((showTimes) => !showTimes)
                }
                onOpenSettings={() => setActive("settings")}
                onOpenSummary={() => setActive("summary")}
                onPeriodChange={setSchedulePeriod}
                onLogout={logout}
                onAddManualEvent={addManualEvent}
                currentUserId={session?.user?.id}
                onUpdateManualEvent={updateManualEvent}
                onDeleteManualEvent={removeManualEvent}
                matchGroups={matchGroups}
                matchUsers={amistadesSeleccionadas}
                peopleCount={calendarioAmigos.length}
                friends={friends}
                friendIds={visibleFriendIds}
                onFriendIdsChange={setMatchFriendIds}
                matchColorFor={matchColorFor}
                activityPalette={profile.activityPalette}
                matchesLoading={matchScheduleLoading}
                showMatches={showMatches}
                onToggleMatches={() => setShowMatches((value) => !value)}
              />
            )}{" "}
            {active === "freeDays" && (
              <FreeDaysView
                schedule={schedule}
                schedulePeriod={schedulePeriod}
                timeZone={displayTimeZone}
                restCodes={restCodes}
                onToggleRestCode={toggleRestCode}
                onMarkWorked={addManualEvent}
                onPeriodChange={setSchedulePeriod}
                onBack={() => setActive("summary")}
              />
            )}{" "}
            {active === "summary" && (
              <Suspense fallback={<div className="p-8 text-sm text-slate-500">Cargando resumen…</div>}>
                <SummaryView
                  schedule={schedule}
                  profile={profile}
                  restCodes={restCodes}
                  onOpenFreeDays={() => setActive("freeDays")}
                  schedulePeriod={schedulePeriod}
                  onPeriodChange={setSchedulePeriod}
                  timeZone={displayTimeZone}
                  theme={theme}
                />
              </Suspense>
            )}
            {active === "settings" && (
              <SettingsView
                theme={theme}
                setTheme={setTheme}
                activityPalette={profile.activityPalette}
                onActivityPaletteChange={updateActivityPalette}
                profile={profile}
                setProfile={setProfile}
                schedule={schedule}
                onAddSchedule={addSchedule}
                onDeleteSchedule={deleteSchedule}
                onSyncSchedule={syncSchedule}
                userId={session?.user?.id}
                timeZonePreference={profile.displayTimeZone}
                baseIata={profile.base}
                onTimeZoneChange={updateDisplayTimeZone}
                showRestDayEvents={showRestDayEvents}
                onToggleShowRestDayEvents={updateShowRestDayEvents}
                includeManualEventsInPdf={
                  profile.includeManualEventsInPdf !== false
                }
                onToggleIncludeManualEventsInPdf={(value) => {
                  const nextProfile = {
                    ...profile,
                    includeManualEventsInPdf: value,
                  };
                  setProfile(nextProfile);
                  return session?.user?.id
                    ? saveProfile(session.user.id, nextProfile)
                    : undefined;
                }}
                onDeleteAccount={deleteAccount}
                onLogout={logout}
                syncFailure={syncFailure}
                onOpenFreeDays={() => setActive("freeDays")}
                onRetrySync={async () => {
                  // Reintenta con el enlace guardado y, si va bien, la propia
                  // syncSchedule limpia el aviso.
                  const url = await loadSwiftairCalendarSource(session?.user?.id);
                  await syncSchedule(url);
                }}
              />
            )}
          </main>
          <AppNav
            active={friendsOpen ? "compare" : active}
            setActive={navigateFromFriends}
            timeZonePreference={profile.displayTimeZone}
            baseIata={profile.base}
            baseTimeZone={baseTimeZone}
            displayTimeZone={displayTimeZone}
            onTimeZoneChange={updateDisplayTimeZone}
            onLogout={logout}
            onOpenFriends={() => setFriendsOpen(true)}
          />
        </div>
      )}

      {/* Amigos se abre como diálogo sobre la vista actual. En compacto el
          panel reserva el espacio de la barra inferior para mantener visible
          la navegación. */}
      {friendsOpen && (
        <div
          className="fixed inset-x-0 top-0 bottom-[calc(51px+max(8px,env(safe-area-inset-bottom)))] z-[80] flex items-end justify-center bg-slate-950/40 backdrop-blur-[2px] sm:items-center sm:p-4 lg:inset-0"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setFriendsOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Amigos"
            onMouseDown={(event) => event.stopPropagation()}
            className="relative z-10 h-full max-h-full w-full max-w-3xl overflow-y-auto bg-[#F5F6F8] shadow-2xl dark:bg-[#090B10] sm:rounded-[24px] lg:h-[min(90dvh,900px)] lg:max-h-[min(90dvh,900px)]"
          >
            <FriendsPanel
              onFriendsChanged={refreshFriends}
              friendActivityColors={profile.friendActivityColors}
              onFriendActivityColorChange={updateFriendActivityColor}
              onBack={() => setFriendsOpen(false)}
            />
          </section>
        </div>
      )}
      <PwaInstallPrompt theme={theme} aboveBottomNav={screen === "app"} />
    </div>
  );
}
