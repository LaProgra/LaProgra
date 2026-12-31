const FLIGHT_NUMBER_PATTERN = /^(?=.*\d)[A-Z0-9]{1,8}$/;

function normalizeFlightNumber(value) {
  if (typeof value !== "string") return "";
  const flightNumber = value.trim().replace(/\s+/g, "").toUpperCase();
  return FLIGHT_NUMBER_PATTERN.test(flightNumber) ? flightNumber : "";
}

function isInProgress(start, end, now) {
  const startAt = Date.parse(start || "");
  const endAt = Date.parse(end || "");
  return Number.isFinite(startAt) && Number.isFinite(endAt) && startAt <= now && now < endAt;
}

/** Returns the flight number for the active leg/event, or an empty string. */
export function getActiveFlightNumber(event, now = Date.now()) {
  if (!event || event.situated) return "";

  const legs = Array.isArray(event.legs) ? event.legs : [];
  if (legs.length) {
    for (const leg of legs) {
      const flightNumber = normalizeFlightNumber(leg.flightNumber || event.flightNumber);
      const start = leg.departureAt || leg.startsAt || event.startsAt;
      const end = leg.arrivalAt || leg.endsAt || event.endsAt;
      if (flightNumber && isInProgress(start, end, now)) return flightNumber;
    }
    return "";
  }

  const flightNumber = normalizeFlightNumber(event.flightNumber);
  return flightNumber && isInProgress(event.startsAt, event.endsAt, now)
    ? flightNumber
    : "";
}

export function getNextFlightStatusChange(events = [], now = Date.now()) {
  let nextChange = Infinity;
  for (const event of events) {
    if (!event || event.situated) continue;
    const legs = Array.isArray(event.legs) && event.legs.length ? event.legs : [event];
    for (const leg of legs) {
      if (!normalizeFlightNumber(leg.flightNumber || event.flightNumber)) continue;
      const start = Date.parse(leg.departureAt || leg.startsAt || event.startsAt || "");
      const end = Date.parse(leg.arrivalAt || leg.endsAt || event.endsAt || "");
      if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) continue;
      if (start > now) nextChange = Math.min(nextChange, start);
      if (end > now) nextChange = Math.min(nextChange, end);
    }
  }
  return Number.isFinite(nextChange) ? nextChange : null;
}

export function getFlightRadarUrl(flightNumber) {
  const normalized = normalizeFlightNumber(flightNumber);
  return normalized
    ? `https://www.flightradar24.com/${encodeURIComponent(normalized)}`
    : "";
}
