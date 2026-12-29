import { useCallback, useEffect, useMemo, useState } from "react";

import { compareFriendSchedules, groupFriendMatches, loadFriendSchedule } from "../lib/scheduleService";

const FRIEND_SCHEDULE_CACHE_TTL_MS = 5 * 60 * 1000;
const friendScheduleCache = new Map();

/**
 * Las amistades elegidas y sus programaciones, listas para el calendario.
 *
 * Vive fuera de la vista para mantener en un solo lugar la carga de agendas y
 * la construcción de coincidencias, evitando repetir reglas entre pantallas.
 *
 * No pide nada hasta que hay amistades; carga los períodos visibles y conserva
 * cinco minutos la respuesta por combinación de amistades y períodos.
 */
export function useFriendSchedules({ friendIds = [], month, year, periods }) {
  const [scheduleUsers, setScheduleUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // La clave identifica amistades y los meses que aportan celdas visibles.
  const requestedPeriods = periods?.length ? periods : [{ month, year }];
  const periodsKey = requestedPeriods
    .map(({ month: periodMonth, year: periodYear }) => `${periodYear}-${periodMonth}`)
    .sort()
    .join(",");
  const key = useMemo(
    () => `${[...friendIds].sort().join(",")}|${periodsKey}`,
    [friendIds, periodsKey],
  );

  useEffect(() => {
    if (!friendIds.length) {
      setScheduleUsers([]);
      setLoading(false);
      setError("");
      return undefined;
    }
    const cached = friendScheduleCache.get(key);
    if (cached && Date.now() - cached.loadedAt < FRIEND_SCHEDULE_CACHE_TTL_MS) {
      setScheduleUsers(cached.users);
      setLoading(false);
      setError("");
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    setError("");
    Promise.all(
      requestedPeriods.map(({ month: periodMonth, year: periodYear }) =>
        loadFriendSchedule(friendIds, periodMonth, periodYear),
      ),
    )
      .then((periodUsers) => {
        const usersById = new Map();
        periodUsers.flat().forEach((user) => {
          if (!usersById.has(user.id)) {
            usersById.set(user.id, { ...user, events: [] });
          }
          const merged = usersById.get(user.id);
          const eventKeyOf = (event) =>
            event.id ||
            `${event.year}-${event.month}-${event.day}-${event.startsAt || event.label}`;
          const eventsById = new Map(
            merged.events.map((event) => [eventKeyOf(event), event]),
          );
          (user.events || []).forEach((event) => {
            const eventKey = eventKeyOf(event);
            if (!eventsById.has(eventKey)) eventsById.set(eventKey, event);
          });
          merged.events = [...eventsById.values()];
        });
        const schedules = [...usersById.values()];
        friendScheduleCache.set(key, { users: schedules, loadedAt: Date.now() });
        if (!cancelled) setScheduleUsers(schedules);
      })
      .catch(() => {
        if (!cancelled) {
          setError("No se han podido cargar los turnos de tus amistades.");
          setScheduleUsers([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // `key` ya resume amistades y los períodos pedidos.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { scheduleUsers, loading, error };
}

/**
 * Las coincidencias de los períodos visibles, agrupadas.
 *
 * Aplica las mismas reglas de negocio (mismo sitio, firma, umbrales) cada vez
 * que el calendario construye coincidencias para las amistades elegidas.
 */
export function useSharedMatches({
  myEvents = [],
  scheduleUsers = [],
  periods,
  month,
  year,
  baseIata,
  timeZone,
  restCodes = new Set(),
  mode = "all",
}) {
  const matches = useMemo(() => {
    const comparisonPeriods = periods?.length ? periods : [{ month, year }];
    return comparisonPeriods.flatMap((period) =>
      compareFriendSchedules(myEvents, scheduleUsers, {
        mode,
        month: period.month,
        year: period.year,
        baseIata,
        timeZone,
        restCodes,
      }),
    );
  }, [myEvents, scheduleUsers, mode, month, year, periods, baseIata, timeZone, restCodes]);

  const groups = useMemo(() => groupFriendMatches(matches), [matches]);

  return { matches, groups };
}

/** Vuelve a cargar las amistades cuando haga falta (aceptar, borrar…). */
export function useFriendships() {
  const [friends, setFriends] = useState([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const { loadFriendships } = await import("../lib/scheduleService");
      const network = await loadFriendships();
      setFriends(network.friends || []);
    } finally {
      setLoading(false);
    }
  }, []);

  return { friends, setFriends, loading, refresh };
}
