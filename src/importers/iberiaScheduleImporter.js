import { getAirportCity, getAirportTimeZone } from "../lib/airports";
import { zonedDateTimeToUtc } from "../lib/timeZone";

const IBERIA_SCHEDULE_TIME_ZONE = "Europe/Madrid";

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const character = text[i];

    if (character === '"' && text[i + 1] === '"' && quoted) {
      cell += '"';
      i += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === "," && !quoted) {
      row.push(cell.trim());
      cell = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += character;
    }
  }

  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

export { getAirportCity, getAirportTimeZone };

function parseDate(value) {
  const match = value.match(
    /^(?:(\d{4})[-/]((?:0?[1-9])|(?:1[0-2]))[-/](\d{1,2})|(\d{1,2})[-/]((?:0?[1-9])|(?:1[0-2]))[-/](\d{4}))/
  );
  if (!match) return null;

  return {
    year: Number(match[1] || match[6]),
    month: Number(match[2] || match[5]),
    day: Number(match[3] || match[4]),
  };
}

function splitActivitySubject(subject) {
  const separatorIndex = subject.search(/-|:/);

  if (separatorIndex === -1) {
    return {
      label: (subject || "ACT").slice(0, 8).toUpperCase(),
      description: subject || "ACT",
    };
  }

  return {
    label: subject.slice(0, separatorIndex).trim().toUpperCase(),
    description: subject.slice(separatorIndex + 1),
  };
}

function nextDay(date) {
  const next = new Date(Date.UTC(date.year, date.month - 1, date.day + 1));
  return {
    year: next.getUTCFullYear(),
    month: next.getUTCMonth() + 1,
    day: next.getUTCDate(),
  };
}

function compareDates(left, right) {
  return (
    Date.UTC(left.year, left.month - 1, left.day) -
    Date.UTC(right.year, right.month - 1, right.day)
  );
}

function minutesFromMidnight(value) {
  const match = String(value || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function hasFullDayTimes(start, end) {
  const startMinutes = minutesFromMidnight(start);
  const endMinutes = minutesFromMidnight(end);
  // Outlook/Iberia sometimes exports all-day schedules from 00:01 instead of
  // 00:00. That one-minute offset is still a full-day boundary; e.g. 09:30 is
  // not, even when the all-day flag is accidentally set.
  return startMinutes !== null && startMinutes <= 1 && endMinutes === 23 * 60 + 59;
}

function datesBetweenInclusive(startDate, endDate) {
  const dates = [];
  let current = startDate;

  while (compareDates(current, endDate) <= 0) {
    dates.push(current);
    current = nextDay(current);
  }

  return dates;
}

export function importIberiaSchedule(text) {
  const rows = parseCsvRows(text);
  if (rows.length < 2) return { events: {}, period: null };

  const importedEvents = {};
  let firstPeriod = null;
  let pendingFirma = { at: null };

  rows.slice(1).forEach((row) => {
    const subject = (row[0] || "").trim();
    if (!subject) return;

    const startDate = (row[1] || "").trim();
    const start = (row[2] || "").trim();
    const endDate = (row[3] || "").trim();
    const end = (row[4] || "").trim();
    const allDayFlag =
      (row[5] || "").trim().toLocaleLowerCase("es") === "verdadero";
    // El bit de Outlook puede contradecir las horas exportadas. Se considera
    // de día completo solo si no trae horas o si estas sí abarcan el día entero.
    const isAllDay =
      allDayFlag && ((!start && !end) || hasFullDayTimes(start, end));
    const date = parseDate(startDate);

    if (!date) return;

    let endDateParts = parseDate(endDate) || date;
    let startsAt = null;
    let endsAt = null;

    if (!isAllDay) {
      startsAt = zonedDateTimeToUtc(
        date,
        start,
        IBERIA_SCHEDULE_TIME_ZONE
      );
      endsAt = zonedDateTimeToUtc(
        endDateParts,
        end,
        IBERIA_SCHEDULE_TIME_ZONE
      );

      if (startsAt && endsAt && new Date(endsAt) <= new Date(startsAt)) {
        endDateParts = nextDay(endDateParts);
        endsAt = zonedDateTimeToUtc(
          endDateParts,
          end,
          IBERIA_SCHEDULE_TIME_ZONE
        );
      }
    }

    const routeMatch = subject.match(
      /([A-Z]{2,3})(\d{3,4})\s+([A-Z]{3})\d{4}-([A-Z]{3})\d{4}/i
    );
    const activitySubject = splitActivitySubject(subject);
    const label = routeMatch
      ? `${routeMatch[3].toUpperCase()}-${routeMatch[4].toUpperCase()}`
      : activitySubject.label;
    const flightNumber = routeMatch
      ? `${routeMatch[1].toUpperCase()}${routeMatch[2]}`
      : "";
    const lowerSubject = subject.toLowerCase();
    const type =
      lowerSubject.includes("libre") || lowerSubject.includes("rest") || lowerSubject.includes("vacaciones")
        ? "rest"
        : lowerSubject.includes("reserva") || lowerSubject.includes("reserve")
          ? "reserve"
          : lowerSubject.includes("form") ||
              lowerSubject.includes("train") ||
              lowerSubject.includes("alumno")
            ? "training"
            : "duty";

    if (lowerSubject.includes("firma")) {
      pendingFirma = {
        at: isAllDay
          ? null
          : zonedDateTimeToUtc(
              date,
              start,
              IBERIA_SCHEDULE_TIME_ZONE
            ),
      };
    }

    const routeCities = routeMatch
      ? `${getAirportCity(routeMatch[3]) || routeMatch[3].toUpperCase()} - ${getAirportCity(routeMatch[4]) || routeMatch[4].toUpperCase()}`
      : "";
    const description = routeMatch ? routeCities : activitySubject.description;

    if (!lowerSubject.includes("firma")) {
      const slabDates = isAllDay
        ? datesBetweenInclusive(
            date,
            compareDates(endDateParts, date) >= 0 ? endDateParts : date
          )
        : [date];

      slabDates.forEach((slabDate) => {
        if (!importedEvents[slabDate.day]) importedEvents[slabDate.day] = [];

        importedEvents[slabDate.day].push({
          day: slabDate.day,
          label,
          desc: description,
          flightNumber,
          situated: flightNumber.startsWith("VS"),
          firmaAt: isAllDay ? null : pendingFirma.at,
          startsAt: isAllDay ? null : startsAt,
          endsAt: isAllDay ? null : endsAt,
          // Iberia ya trae la ruta en el asunto (IB1234 LEMD1234-LEBL1234);
          // se publica como pierna para que la comparación use horas reales.
          legs:
            !isAllDay && routeMatch && startsAt && endsAt
              ? [{
                  sequence: 1,
                  flightNumber,
                  originIata: routeMatch[3].toUpperCase(),
                  destinationIata: routeMatch[4].toUpperCase(),
                  departureAt: startsAt,
                  arrivalAt: endsAt,
                }]
              : [],
          isAllDay,
          type,
          month: slabDate.month,
          year: slabDate.year,
        });
      });

      pendingFirma = { at: null };
    }

    if (!firstPeriod) firstPeriod = { month: date.month, year: date.year };
  });

  return { events: importedEvents, period: firstPeriod };
}
