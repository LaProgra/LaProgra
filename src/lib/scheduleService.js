import { supabase } from "./supabaseClient";
import { getAirportCity } from "./airports";
import { isProgrammedActivity } from "./scheduleAnalysis";
import { flightSegments } from "./flightSegments";
import { getDateInTimeZone, zonedDateTimeToUtc } from "./timeZone";
import { sanitizeFriendActivityColors } from "./activityColors";

const normalizeFlightNumber = (value) =>
  String(value || "").toUpperCase().replace(/\s/g, "");

export async function isUsernameAvailable(username) {
  const normalized = String(username || "").trim().toLowerCase();
  const { data, error } = await supabase.rpc("is_username_available", {
    candidate_username: normalized,
  });
  if (error) throw error;
  return data === true;
}

export async function saveProfile(userId, profile) {
  const username = String(profile.username || "").trim().toLowerCase();
  if (!/^[a-z0-9_-]{3,30}$/.test(username)) {
    throw new Error("El nombre de usuario debe tener entre 3 y 30 caracteres: letras, números, guiones o guiones bajos.");
  }
  const { error } = await supabase.from("profiles").upsert({
    id: userId,
    airline: profile.airline,
    base: profile.base,
    base_city: profile.baseCity,
    username,
    display_time_zone: profile.displayTimeZone || "base",
    include_manual_events_in_pdf: profile.includeManualEventsInPdf !== false,
    public_calendar_enabled: profile.publicCalendarEnabled === true,
    show_rest_day_events: profile.showRestDayEvents === true,
    activity_palette: Number.isInteger(profile.activityPalette)
      ? Math.max(0, Math.min(2, profile.activityPalette))
      : 0,
    friend_activity_colors: sanitizeFriendActivityColors(profile.friendActivityColors),
  });
  if (error) {
    if (error.code === "23505") throw new Error("Ese nombre de usuario ya está en uso.");
    throw error;
  }
}

// El PIN no se hashea aquí: viaja en claro por TLS y lo valida la base de
// datos. Si el navegador mandara un hash, quien lo interceptara entraría sin
// conocer el PIN, que es justo lo que pasaba antes.
export async function setPublicCalendarPin(pin) {
  const { error } = await supabase.rpc("set_public_calendar_pin", {
    new_pin: String(pin ?? ""),
  });
  if (error) throw new Error("No se ha podido guardar el PIN.");
}

export async function clearPublicCalendarPin() {
  const { error } = await supabase.rpc("clear_public_calendar_pin");
  if (error) throw new Error("No se ha podido quitar el PIN.");
}

// El hash y la sal del PIN no salen del servidor: el cliente solo necesita
// saber si hay PIN puesto, y eso lo da `has_public_calendar_pin` (columna
// generada, ver la migración). Pedir el hash para reducirlo a un booleano aquí
// seguiría mandándolo por la red.
export async function loadProfile(userId) {
  const { data, error } = await supabase
    .from("profiles")
    .select(
      "id, airline, base, base_city, username, display_time_zone, " +
        "include_manual_events_in_pdf, public_calendar_enabled, " +
        "show_rest_day_events, has_public_calendar_pin, activity_palette, " +
        "friend_activity_colors",
    )
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return data;
  const {
    has_public_calendar_pin,
    activity_palette,
    friend_activity_colors,
    ...profile
  } = data;
  return {
    ...profile,
    activityPalette: Number.isInteger(activity_palette)
      ? Math.max(0, Math.min(2, activity_palette))
      : 0,
    friendActivityColors: sanitizeFriendActivityColors(friend_activity_colors),
    hasPublicCalendarPin: has_public_calendar_pin === true,
  };
}

export async function searchProfiles(query) {
  const { data, error } = await supabase.rpc("search_profiles", { search_term: String(query || "").replace(/^@/, "").trim() });
  if (error) throw error;
  return data || [];
}

export async function loadFriendships() {
  const { data, error } = await supabase.rpc("load_friendships");
  if (error) throw error;
  return { friends: data?.friends || [], received: data?.received || [], sent: data?.sent || [] };
}

export async function sendFriendRequest(targetUserId) {
  const { data, error } = await supabase.rpc("send_friend_request", { target_user_id: targetUserId });
  if (error) {
    if (error.message?.includes("already_friends")) throw new Error("Ya sois amigos.");
    if (error.message?.includes("request_already_pending") || error.code === "23505") throw new Error("Ya existe una solicitud con este usuario.");
    throw error;
  }
  return data;
}

export async function respondToFriendRequest(requestId, status) {
  const { data, error } = await supabase.rpc("respond_friend_request", { request_id: requestId, next_status: status });
  if (error) throw error;
  return data;
}

export async function cancelFriendRequest(requestId) {
  const { data, error } = await supabase.rpc("cancel_friend_request", {
    request_id: requestId,
  });
  if (error) {
    if (error.message?.includes("friend_request_not_found")) {
      throw new Error("La solicitud ya no está pendiente.");
    }
    throw error;
  }
  return data;
}

export async function removeFriend(friendUserId) {
  const { error } = await supabase.rpc("remove_friendship", {
    friend_user_id: friendUserId,
  });
  if (error) {
    if (error.message?.includes("friendship_not_found")) {
      throw new Error("La amistad ya no existe.");
    }
    throw error;
  }
}

export async function loadFriendSchedule(friendUserIds, month, year) {
  const { data, error } = await supabase.rpc("load_friend_schedule", {
    friend_user_ids: friendUserIds,
    requested_month: month,
    requested_year: year,
  });
  if (error) throw error;
  return data?.users || [];
}

// La comparación vive en friendMatches.js: es lógica pura y se prueba con
// programaciones de verdad sin levantar Supabase. Se re-exporta aquí para no
// romper los imports existentes.
export { compareFriendSchedules, groupFriendMatches, MATCH_CATEGORIES } from "./friendMatches";

function buildUserPresences(user, periodStart, periodEnd) {
  const airport = [];
  const city = [];
  const base = normalizeAirportIata(user.base);
  const baseEvent = { label: "Base", flightNumber: "", type: "base" };
  let location = base;
  let contextEvent = baseEvent;
  let cursor = periodStart;
  const events = [...(user.events || [])].sort((a, b) => eventTimestamp(a) - eventTimestamp(b));
  let cityExpiresAt = Infinity;
  const addCity = (startAt, endAt, event = contextEvent) => {
    if (!location || endAt <= startAt) return;
    const start = Math.max(startAt, periodStart);
    const end = Math.min(endAt, periodEnd, cityExpiresAt);
    if (end <= start) return;
    const cityName = getAirportCity(location) || location;
    city.push({
      kind: location === base ? "base" : "city",
      airportIata: location,
      city: cityName,
      cityKey: cityName.trim().toLocaleLowerCase("es"),
      startAt: start,
      endAt: end,
      event,
      eventKey: event.id || `${event.year}-${event.month}-${event.day}-${event.label || "event"}`,
      user,
    });
  };

  const flights = events.flatMap((event) => flightSegments(event).map((segment, index) => ({
    ...segment,
    event,
    firmaAt: index === 0 && event.firmaAt ? new Date(event.firmaAt).getTime() : null,
    eventKey: event.id || `${event.year}-${event.month}-${event.day}-${event.label || "event"}`,
  }))).filter((flight) => Number.isFinite(flight.departureAt) && Number.isFinite(flight.arrivalAt) && flight.arrivalAt > flight.departureAt).sort((a, b) => a.departureAt - b.departureAt);

  flights.forEach((flight) => {
    const origin = normalizeAirportIata(flight.originIata);
    const destination = normalizeAirportIata(flight.destinationIata);
    if (flight.arrivalAt <= periodStart) {
      if (destination) {
        location = destination;
        contextEvent = flight.event;
        cityExpiresAt = destination === base ? Infinity : flight.arrivalAt + 12 * 60 * 60 * 1000;
      }
      cursor = Math.max(cursor, flight.arrivalAt);
      return;
    }
    if (flight.departureAt >= periodEnd) return;

    if (origin) location = origin;
    const reportTime = Number.isFinite(flight.firmaAt) ? flight.firmaAt : flight.departureAt;
    addCity(cursor, reportTime);

    if (origin && flight.firmaAt !== null && flight.firmaAt < flight.departureAt) {
      const startAt = Math.max(flight.firmaAt, periodStart);
      const endAt = Math.min(flight.departureAt, periodEnd);
      if (endAt > startAt) airport.push({
        kind: "firma",
        airportIata: origin,
        startAt,
        endAt,
        event: flight.event,
        eventKey: flight.eventKey,
        user,
      });
    }

    if (destination) {
      const startAt = Math.max(flight.arrivalAt, periodStart);
      const endAt = Math.min(flight.arrivalAt + 60 * 60 * 1000, periodEnd);
      if (endAt > startAt) airport.push({
        kind: "arrival",
        airportIata: destination,
        startAt,
        endAt,
        event: flight.event,
        eventKey: flight.eventKey,
        user,
      });
    }

    cursor = Math.max(cursor, flight.arrivalAt);
    if (destination) {
      location = destination;
      contextEvent = flight.event;
      cityExpiresAt = destination === base ? Infinity : flight.arrivalAt + 12 * 60 * 60 * 1000;
    }
  });

  addCity(cursor, periodEnd);
  return { airport, city, flights };
}

function hasBlockingActivity(user, startAt, endAt, timeZone) {
  return (user.events || []).some((event) => {
    if (!isProgrammedActivity(event)) return false;
    let activityStart;
    let activityEnd;
    if (event.startsAt) {
      activityStart = new Date(event.startsAt).getTime();
      activityEnd = event.endsAt
        ? new Date(event.endsAt).getTime()
        : activityStart + 24 * 60 * 60 * 1000;
    } else if (event.year && event.month && event.day) {
      const next = new Date(Date.UTC(event.year, event.month - 1, event.day + 1));
      activityStart = new Date(zonedDateTimeToUtc({ year: event.year, month: event.month, day: event.day }, "00:00", timeZone)).getTime();
      activityEnd = new Date(zonedDateTimeToUtc({ year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() }, "00:00", timeZone)).getTime();
    }
    return Number.isFinite(activityStart)
      && Number.isFinite(activityEnd)
      && activityStart < endAt
      && activityEnd > startAt;
  });
}

function findBoundaryEvent(user, boundaryAt) {
  return (user.events || []).find((event) => {
    const times = [event.firmaAt, event.startsAt]
      .filter(Boolean)
      .map((value) => new Date(value).getTime());
    return times.some((time) => Math.abs(time - boundaryAt) < 60 * 1000);
  }) || { label: "Siguiente actividad", type: "duty" };
}

function eventDateKeys(event, timeZone) {
  if (!event.startsAt || !event.endsAt) {
    return event.year && event.month && event.day
      ? [`${event.year}-${String(event.month).padStart(2, "0")}-${String(event.day).padStart(2, "0")}`]
      : [];
  }
  const start = new Date(event.startsAt);
  const end = new Date(new Date(event.endsAt).getTime() - 1);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return [];
  const keys = [];
  const cursor = getDateInTimeZone(timeZone, start);
  const last = getDateInTimeZone(timeZone, end);
  let date = new Date(Date.UTC(cursor.year, cursor.month - 1, cursor.day));
  const lastDate = Date.UTC(last.year, last.month - 1, last.day);
  while (date.getTime() <= lastDate) {
    keys.push(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`);
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return keys;
}



export function buildAirportPresence(event, eventIndex = 0, options = {}) {
  const legs = [...(event.legs || [])].sort((a, b) => a.sequence - b.sequence);
  const eventKey = event.id || `${event.year}-${event.month}-${event.day}-${event.label || "event"}-${eventIndex}`;
  const presence = (kind, airportIata, startAt, endAt, at) => ({ kind, airportIata, startAt, endAt, at, event, eventKey });
  const baseIata = normalizeAirportIata(options.baseIata);
  const dayStart = Date.UTC(event.year, event.month - 1, event.day);
  const defaultStart = event.startsAt ? new Date(event.startsAt).getTime() : dayStart;
  const defaultEnd = event.endsAt ? new Date(event.endsAt).getTime() : dayStart + 24 * 60 * 60 * 1000;
  if (!legs.length) {
    const route = String(event.label || "").toUpperCase().replace(/\s/g, "").split("-");
    const originIata = normalizeAirportIata(route[0]);
    const destinationIata = normalizeAirportIata(route[1]);
    if (!originIata || !destinationIata) {
      return baseIata ? [presence("base", baseIata, defaultStart, defaultEnd, defaultStart)] : [];
    }
    return [
      ...(event.startsAt && event.endsAt ? [presence("travel", null, new Date(event.startsAt).getTime(), new Date(event.endsAt).getTime(), new Date(event.startsAt).getTime())] : []),
      // La firma es presencial en el origen del vuelo. Antes había un
      // `firmaAirportIata ||` aquí, pero nadie rellenaba esa columna.
      ...(event.firmaAt && event.startsAt ? [presence("firma", originIata, new Date(event.firmaAt).getTime(), new Date(event.startsAt).getTime(), new Date(event.firmaAt).getTime())] : event.startsAt ? [presence("departure", originIata, new Date(event.startsAt).getTime(), new Date(event.startsAt).getTime(), new Date(event.startsAt).getTime())] : []),
      ...(event.endsAt ? [presence("arrival", destinationIata, new Date(event.endsAt).getTime(), Infinity, new Date(event.endsAt).getTime())] : []),
    ];
  }
  const presences = [];
  legs.forEach((leg, index) => {
    const departure = leg.departureAt ? new Date(leg.departureAt).getTime() : null;
    const arrival = leg.arrivalAt ? new Date(leg.arrivalAt).getTime() : null;
    const originIata = normalizeAirportIata(leg.originIata) || baseIata;
    const destinationIata = normalizeAirportIata(leg.destinationIata) || baseIata;
    if (index === 0 && event.firmaAt && departure !== null && originIata) presences.push(presence("firma", originIata, new Date(event.firmaAt).getTime(), departure, new Date(event.firmaAt).getTime()));
    else if (departure !== null && originIata) presences.push(presence("departure", originIata, departure, departure, departure));
    if (arrival !== null && destinationIata) {
      const nextDeparture = legs[index + 1]?.departureAt ? new Date(legs[index + 1].departureAt).getTime() : Infinity;
      presences.push(presence(index < legs.length - 1 ? "stay" : "arrival", destinationIata, arrival, nextDeparture, arrival));
    }
    if (departure !== null && arrival !== null) presences.push(presence("travel", null, departure, arrival, departure));
  });
  return presences;
}

function normalizeAirportIata(value) {
  const normalized = String(value || "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(normalized) ? normalized : null;
}

export async function saveScheduleEvents(userId, eventsByDay) {
  const { rows, events } = scheduleRows(userId, eventsByDay);
  // sustituye la programación anterior del usuario
  const { error: deleteError } = await supabase
    .from("schedule_events")
    .delete()
    .eq("user_id", userId);
  if (deleteError) throw deleteError;
  if (rows.length === 0) return;
  const { data: inserted, error } = await supabase
    .from("schedule_events")
    .insert(rows)
    .select("id, day, month, year, label");
  if (error) throw error;
  await insertEventLegs(inserted, events);
}

export async function saveAdditionalScheduleEvents(userId, eventsByDay) {
  const { rows, events } = scheduleRows(userId, eventsByDay);
  const periods = [
    ...new Map(
      rows.map(({ month, year }) => [`${year}-${month}`, { month, year }]),
    ).values(),
  ];

  for (const { month, year } of periods) {
    const { error } = await supabase
      .from("schedule_events")
      .delete()
      .eq("user_id", userId)
      .eq("month", month)
      .eq("year", year)
      .or("source.is.null,source.eq.imported");
    if (error) throw error;
  }

  if (rows.length === 0) return;
  const { data: inserted, error } = await supabase
    .from("schedule_events")
    .insert(rows)
    .select("id, day, month, year, label");
  if (error) throw error;
  await insertEventLegs(inserted, events);
}

export async function deleteScheduleMonth(userId, month, year) {
  const { error } = await supabase
    .from("schedule_events")
    .delete()
    .eq("user_id", userId)
    .eq("month", month)
    .eq("year", year)
    .or("source.is.null,source.eq.imported");
  if (error) throw error;
}

export async function loadSwiftairCalendarSource(userId) {
  const { data, error } = await supabase
    .from("swiftair_calendar_sources")
    .select("webcal_url")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data?.webcal_url || "";
}

// Último fallo de la sincronización automática, si lo hubo. Lo escribe el cron
// (ver record_swiftair_sync_failure): el botón de reimportar enseña el error al
// momento, así que aquí solo importan los fallos que ocurrieron sin nadie
// mirando.
export async function loadSyncFailure(userId) {
  const { data, error } = await supabase
    .from("swiftair_calendar_sources")
    .select("last_sync_error, last_sync_failed_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!data?.last_sync_error) return null;
  return {
    message: data.last_sync_error,
    failedAt: data.last_sync_failed_at,
  };
}

// Etiquetas que la persona ha marcado como descanso. Se cargan una vez al
// abrir la app porque el resumen las necesita para calcular los días libres.
export async function loadRestCodes() {
  const { data, error } = await supabase.rpc("load_rest_codes");
  if (error) throw error;
  return new Set(Array.isArray(data) ? data : []);
}

export async function addRestCode(label) {
  const { error } = await supabase.rpc("add_rest_code", {
    rest_label: String(label || "").trim().toUpperCase(),
  });
  if (error) throw new Error("No se ha podido guardar esa etiqueta.");
}

export async function removeRestCode(label) {
  const { error } = await supabase.rpc("remove_rest_code", {
    rest_label: String(label || "").trim().toUpperCase(),
  });
  if (error) throw new Error("No se ha podido quitar esa etiqueta.");
}

export async function clearSyncFailure(userId) {
  const { error } = await supabase.rpc("clear_swiftair_sync_failure", {
    target_user_id: userId,
  });
  if (error) throw error;
}

export async function syncSwiftairSchedule(webcalUrl) {
  const { data, error } = await supabase.functions.invoke("swiftair-sync", {
    body: { webcalUrl },
  });
  if (error) {
    const errorBody = await error.context?.json?.().catch(() => null);
    throw new Error(errorBody?.error || error.message);
  }
  if (!data?.events) {
    throw new Error("La sincronización no ha devuelto una programación válida.");
  }
  return data;
}

export async function saveManualEvent(userId, event) {
  const { rows, events } = scheduleRows(userId, { [event.day]: [event] });
  const [row] = rows;
  const { data, error } = await supabase
    .from("schedule_events")
    .insert({ ...row, source: "manual", visibility: event.visibility || "private" })
    .select("*")
    .single();
  if (error) throw error;
  await insertEventLegs([{ id: data.id }], events);
  return {
    ...event,
    id: data.id,
    ownerId: userId,
    day: data.day,
    month: data.month,
    year: data.year,
    source: data.source,
    visibility: data.visibility,
  };
}

export async function updateManualEvent(userId, event) {
  if (!event?.id) throw new Error("No se ha encontrado el evento.");
  const { rows, events } = scheduleRows(userId, { [event.day]: [event] });
  const [row] = rows;
  const { data, error } = await supabase
    .from("schedule_events")
    .update({ ...row, source: "manual", visibility: event.visibility || "private" })
    .eq("id", event.id)
    .eq("user_id", userId)
    .eq("source", "manual")
    .select("*")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("No se ha encontrado el evento manual.");

  const { error: legsError } = await supabase
    .from("schedule_event_legs")
    .delete()
    .eq("schedule_event_id", event.id);
  if (legsError) throw legsError;
  await insertEventLegs([{ id: event.id }], events);

  return {
    ...event,
    id: data.id,
    ownerId: userId,
    day: data.day,
    month: data.month,
    year: data.year,
    source: data.source,
    visibility: data.visibility,
  };
}

export async function deleteManualEvent(userId, eventId) {
  if (!eventId) throw new Error("No se ha encontrado el evento.");
  const { data, error } = await supabase
    .from("schedule_events")
    .delete()
    .eq("id", eventId)
    .eq("user_id", userId)
    .eq("source", "manual")
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("No se ha encontrado el evento manual.");
}

export async function deleteAccount() {
  const { data, error } = await supabase.functions.invoke("delete-account", { body: {} });
  if (error) {
    const errorBody = await error.context?.json?.().catch(() => null);
    throw new Error(errorBody?.error || error.message);
  }
  if (!data?.success) throw new Error("No se ha podido eliminar la cuenta.");
}

// Las piernas no viajan en la fila: `schedule_events` no tiene columna `legs`
// (viven en `schedule_event_legs`). Mandarla en el insert hace que PostgREST
// rechace la petición entera con PGRST204 y no se guarde nada. Por eso las
// filas y los eventos se devuelven por separado: las filas van a la base y los
// eventos (que sí traen `legs`) se usan para escribir las piernas.
function scheduleRows(userId, eventsByDay) {
  const events = Object.entries(eventsByDay).flatMap(([day, dayEvents]) =>
    dayEvents.map((event) => ({ ...event, day: Number(day) })),
  );
  const rows = Object.entries(eventsByDay).flatMap(([day, dayEvents]) =>
    dayEvents.map((event) => ({
      user_id: userId,
      day: Number(day),
      month: event.month,
      year: event.year,
      label: event.label,
      description: event.desc,
      starts_at: event.startsAt || null,
      ends_at: event.endsAt || null,
      type: event.type,
      flight_number: event.flightNumber || null,
      situated: event.situated || false,
      firma_at: event.firmaAt || null,
      source: event.source || "imported",
      visibility: event.visibility || "private",
    })),
  );
  return { rows, events };
}

// schedule_event_legs guarda los tramos de vuelo de cada evento. Es lo que usa
// la comparación entre amigos (load_friend_schedule) para saber en qué avión
// está cada uno, en lugar de partir el label "MAD-BCN".
async function insertEventLegs(insertedRows, events) {
  // PostgREST no promete devolver las filas en el orden en que se insertaron,
  // así que se emparejan por lo que identifica al evento (día, mes, año y
  // etiqueta) en lugar de por posición: si el orden cambiara, una pierna
  // acabaría colgada de otro vuelo y la comparación entre amigos mostraría
  // rutas que no son.
  const clave = (item) => `${item?.day}|${item?.month}|${item?.year}|${item?.label}`;
  const pendientes = new Map();
  (events || []).forEach((event) => {
    const k = clave(event);
    if (!pendientes.has(k)) pendientes.set(k, []);
    pendientes.get(k).push(event);
  });

  const legs = [];
  (insertedRows || []).forEach((inserted, index) => {
    const cola = pendientes.get(clave(inserted));
    const event = cola?.length ? cola.shift() : events[index];
    (event?.legs || []).forEach((leg, legIndex) => {
      if (!leg?.originIata || !leg?.destinationIata) return;
      legs.push({
        schedule_event_id: inserted.id,
        sequence: leg.sequence ?? legIndex + 1,
        flight_number: leg.flightNumber || event.flightNumber || null,
        origin_iata: leg.originIata,
        destination_iata: leg.destinationIata,
        departure_at: leg.departureAt || null,
        arrival_at: leg.arrivalAt || null,
      });
    });
  });
  if (!legs.length) return;
  const { error } = await supabase.from("schedule_event_legs").insert(legs);
  if (error) throw error;
}

function eventTimestamp(event) {
  return event.startsAt
    ? new Date(event.startsAt).getTime()
    : Date.UTC(event.year, event.month - 1, event.day);
}

// PostgREST devuelve como mucho 1000 filas por petición. Un usuario con más de
// un año de programación (el feed trae ~460 eventos por año) se queda corto, así
// que se pide por páginas ordenadas por id, que es único y estable.
const PAGE_SIZE = 1000;

async function fetchAllPages(buildQuery) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await buildQuery()
      .order("id")
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE_SIZE) return rows;
  }
}

export async function loadScheduleEvents(userId) {
  const data = await fetchAllPages(() =>
    supabase
      .from("schedule_events")
      .select("*, schedule_event_legs(*)")
      .eq("user_id", userId),
  );

  const eventsByDay = {};
  let period = null;
  data.forEach((row) => {
    if (!eventsByDay[row.day]) eventsByDay[row.day] = [];
    eventsByDay[row.day].push({
      id: row.id,
      ownerId: row.user_id || userId,
      day: row.day,
      label: row.label,
      desc: row.description,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      type: row.type,
      flightNumber: row.flight_number,
      situated: row.situated,
      firmaAt: row.firma_at,
      source: row.source || "imported",
      visibility: row.visibility || "private",
      month: row.month,
      year: row.year,
      legs: (row.schedule_event_legs || [])
        .slice()
        .sort((a, b) => a.sequence - b.sequence)
        .map((leg) => ({
          sequence: leg.sequence,
          flightNumber: leg.flight_number,
          originIata: leg.origin_iata,
          destinationIata: leg.destination_iata,
          departureAt: leg.departure_at,
          arrivalAt: leg.arrival_at,
        })),
    });
    if (!period) period = { month: row.month, year: row.year };
  });
  // Las filas llegan en el orden de inserción (el ICS no es cronológico), así
  // que los eventos de cada día se ordenan por instante de inicio.
  Object.values(eventsByDay).forEach((dayEvents) =>
    dayEvents.sort((a, b) => eventTimestamp(a) - eventTimestamp(b)),
  );
  return { events: eventsByDay, period };
}
