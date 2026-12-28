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
 * No pide nada hasta que hay amistades y conserva cinco minutos la respuesta
 * por combinación de amistades y mes, para no repetir cargas al volver.
 */
export function useFriendSchedules({ friendIds = [], month, year }) {
  const [scheduleUsers, setScheduleUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // La clave identifica la combinación pedida: amistades + mes. Cambiarla
  // vuelve a pedir; repetirla no.
  const key = useMemo(
    () => `${[...friendIds].sort().join(",")}|${year}-${month}`,
    [friendIds, month, year],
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
    loadFriendSchedule(friendIds, month, year)
      .then((users) => {
        const schedules = users || [];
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
    // `key` ya resume amistades, mes y año.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { scheduleUsers, loading, error };
}

/**
 * Las coincidencias del mes, agrupadas.
 *
 * Aplica las mismas reglas de negocio (mismo sitio, firma, umbrales) cada vez
 * que el calendario construye coincidencias para las amistades elegidas.
 */
export function useSharedMatches({
  myEvents = [],
  scheduleUsers = [],
  month,
  year,
  baseIata,
  timeZone,
  restCodes = new Set(),
  mode = "all",
}) {
  const matches = useMemo(
    () =>
      compareFriendSchedules(myEvents, scheduleUsers, {
        mode,
        month,
        year,
        baseIata,
        timeZone,
        restCodes,
      }),
    [myEvents, scheduleUsers, mode, month, year, baseIata, timeZone, restCodes],
  );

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
