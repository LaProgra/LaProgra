import { useCallback, useEffect, useMemo, useState } from "react";

import { compareFriendSchedules, groupFriendMatches, loadFriendSchedule } from "../lib/scheduleService";

/**
 * Las amistades y sus programaciones, listas para comparar.
 *
 * Vive fuera de las pantallas porque ahora las necesitan dos: `CompareView`
 * (gestionar amistades y ver el detalle) y el calendario (pintar el modo
 * coincidencias). Con la lógica duplicada, una pantalla podía enseñar una cosa
 * y la otra otra distinta del mismo mes.
 *
 * No pide nada hasta que hay amistades, y no repite la petición al cambiar de
 * pestaña: mientras sea el mismo mes, la respuesta sigue valiendo.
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
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    loadFriendSchedule(friendIds, month, year)
      .then((users) => {
        if (!cancelled) setScheduleUsers(users || []);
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
 * Es el mismo cálculo que usa `CompareView`: mismas reglas de negocio
 * (mismo sitio, firma, umbrales), así que el calendario no puede enseñar
 * coincidencias distintas de las de la lista.
 */
export function useSharedMatches({
  myEvents = [],
  scheduleUsers = [],
  month,
  year,
  baseIata,
  timeZone,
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
      }),
    [myEvents, scheduleUsers, mode, month, year, baseIata, timeZone],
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
