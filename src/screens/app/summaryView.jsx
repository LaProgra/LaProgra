import { useEffect, useMemo, useState } from "react";
import {
  AlarmClock,
  CalendarCheck2,
  Clock3,
  MapPin,
  Moon,
  Plane,
  BedDouble,
  Timer,
  ChevronLeft,
  ChevronRight,
  Info,
  X,
} from "lucide-react";
import { divIcon } from "leaflet";
import {
  MapContainer,
  Marker,
  TileLayer,
  Tooltip,
  ZoomControl,
  useMap,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import {
  getDateInTimeZone,
  getEventDisplayDate,
  formatEventTime,
} from "../../lib/timeZone";
import {
  getAirportCity,
  getAirportCoordinates,
  getAirportTimeZone,
} from "../../lib/airports";
import { countFreeDays } from "../../lib/scheduleAnalysis";
import {
  countEarlyDepartures,
  countLateArrivals,
} from "../../lib/scheduleMetrics";
import { flightSegments, isUsableSegment } from "../../lib/flightSegments";

const HOUR = 60 * 60 * 1000;

function periodLabel(period) {
  return new Intl.DateTimeFormat("es-ES", { month: "long", year: "numeric" })
    .format(new Date(period.year, period.month - 1, 1))
    .replace(" de ", " ");
}

function shortPeriodLabel(period) {
  return new Intl.DateTimeFormat("es-ES", { month: "short", year: "numeric" })
    .format(new Date(period.year, period.month - 1, 1))
    .replace(".", "");
}

// Un único Set vacío en todo el módulo: si se crea uno nuevo en la firma del
// componente, cambia de identidad en cada render e invalida los useMemo.
const EMPTY_REST_CODES = new Set();

// Compara los destinos ya pintados con los recién calculados, para no guardar
// un array equivalente y encadenar renders sin motivo.
function iguales(anteriores, siguientes) {
  if (anteriores.length !== siguientes.length) return false;
  return anteriores.every((anterior, indice) => {
    const siguiente = siguientes[indice];
    return (
      anterior.iata === siguiente.iata &&
      anterior.count === siguiente.count &&
      anterior.city === siguiente.city &&
      anterior.latitude === siguiente.latitude &&
      anterior.longitude === siguiente.longitude
    );
  });
}

export function calculateSummary(
  schedule,
  period,
  timeZone,
  baseIata,
  restCodes = EMPTY_REST_CODES,
) {
  const allEvents = Object.values(schedule || {}).flat();
  const events = allEvents.filter((event) => {
    const date = getEventDisplayDate(event, timeZone);
    return date.month === period.month && date.year === period.year;
  });
  // Días libres: no trabajados, con vacaciones y descansos incluidos. La
  // cuenta la hace countFreeDays a partir de `type`, no de una lista de
  // etiquetas: ver el comentario de src/lib/scheduleAnalysis.js.
  const freeDays = countFreeDays(
    { todos: events },
    period,
    (event) => getEventDisplayDate(event, timeZone)?.day,
    restCodes,
  );
  const timed = events.filter(
    (event) => event.startsAt && event.endsAt && event.type !== "rest",
  );
  // Un "vuelo" es un tramo, no un evento. Es la misma definición que usa la
  // comparación entre amigos (src/lib/flightSegments.js): si el evento trae
  // piernas, cada pierna cuenta; si no, se recurre al label "MAD-LHR".
  // Un evento con dos tramos cuenta como dos vuelos, que es lo correcto.
  const flights = events
    .flatMap((event) =>
      flightSegments(event).map((segment) => ({ ...segment, event })),
    )
    .filter(isUsableSegment);
  const routes = new Map();
  const destinations = new Set();
  const destinationCounts = new Map();
  const airports = new Map();
  flights.forEach((flight) => {
    const { route, originIata: origin, destinationIata: destination } = flight;
    routes.set(route, (routes.get(route) || 0) + 1);
    destinations.add(destination);
    destinationCounts.set(
      destination,
      (destinationCounts.get(destination) || 0) + 1,
    );
    airports.set(origin, (airports.get(origin) || 0) + 1);
    airports.set(destination, (airports.get(destination) || 0) + 1);
  });
  const rankedAirports = [...airports.entries()].sort((a, b) => b[1] - a[1]);
  const base = String(baseIata || "").toUpperCase();
  const skippedBaseAirport =
    rankedAirports[0]?.[0] === base && rankedAirports.length > 1;
  const topAirport = skippedBaseAirport ? rankedAirports[1] : rankedAirports[0];
  const top = (map) => [...map.entries()].sort((a, b) => b[1] - a[1])[0];
  // Las horas y duraciones se derivan solo de tramos reales de vuelo. Así no
  // dependemos de que cada aerolínea etiquete los simuladores de forma igual.
  const flightDurations = flights.map(
    (flight) => (flight.arrivalAt - flight.departureAt) / HOUR,
  );
  const totalHours = flightDurations.reduce((sum, hours) => sum + hours, 0);
  const longestFlight = flightDurations.reduce(
    (longest, hours) => Math.max(longest, hours),
    0,
  );
  // Pernocta: la llegada y la salida siguiente coinciden en aeropuerto o
  // ciudad, la estancia cruza al menos una noche local y es fuera de la base.
  // Se usa la zona del aeropuerto de llegada para detectar los cambios de día.
  const sortedFlights = [...flights].sort(
    (left, right) => left.departureAt - right.departureAt,
  );
  const pernoctas = sortedFlights.slice(0, -1).flatMap((flight, index) => {
    const nextFlight = sortedFlights[index + 1];
    const airport = String(flight.destinationIata || "").toUpperCase();
    const nextAirport = String(nextFlight.originIata || "").toUpperCase();
    if (!airport || !nextAirport) return [];
    const city = getAirportCity(airport);
    const nextCity = getAirportCity(nextAirport);
    const sameCity =
      city &&
      nextCity &&
      city.trim().toLocaleLowerCase() === nextCity.trim().toLocaleLowerCase();
    if (airport !== nextAirport && !sameCity) return [];
    if (!base) return [];
    const baseCity = getAirportCity(base);
    const isBaseCity =
      airport === base ||
      (city &&
        baseCity &&
        city.trim().toLocaleLowerCase() === baseCity.trim().toLocaleLowerCase());
    if (isBaseCity) return [];
    const hours = (nextFlight.departureAt - flight.arrivalAt) / HOUR;
    if (hours <= 0) return [];
    const localTimeZone = getAirportTimeZone(airport) || timeZone;
    const arrivalDate = getDateInTimeZone(localTimeZone, flight.arrivalAt);
    const departureDate = getDateInTimeZone(localTimeZone, nextFlight.departureAt);
    const arrivalLocalDay = Date.UTC(
      arrivalDate.year,
      arrivalDate.month - 1,
      arrivalDate.day,
    );
    const departureLocalDay = Date.UTC(
      departureDate.year,
      departureDate.month - 1,
      departureDate.day,
    );
    const nights =
      (departureLocalDay - arrivalLocalDay) / (24 * 60 * 60 * 1000);
    if (nights <= 0) return [];
    return [
      {
        hours,
        nights,
        airport,
        city: city || airport,
        iata: airport === nextAirport ? airport : `${airport} → ${nextAirport}`,
        day: arrivalDate.day,
        month: arrivalDate.month,
        year: arrivalDate.year,
      },
    ];
  });

  const longestPernocta = pernoctas.sort(
    (left, right) => right.hours - left.hours,
  )[0];
  const totalPernoctas = pernoctas.reduce(
    (sum, pernocta) => sum + pernocta.nights,
    0,
  );
  const pernoctaIatas = [...new Set(pernoctas.map((pernocta) => pernocta.iata))];
  // Solo vuelos y antes de las 08:00. La regla vive en scheduleMetrics, junto
  // a la de las llegadas tarde.
  const early = countEarlyDepartures(events, timeZone);
  // Antes se miraba solo la hora de llegada (>= 23), y un vuelo que aterriza a
  // las 00:13 quedaba fuera. La regla vive en scheduleMetrics y tiene en cuenta
  // el día, no solo la hora.
  const late = countLateArrivals(events, timeZone);
  return {
    events,
    timed,
    flights,
    routes,
    destinations,
    destinationCounts,
    airports,
    topRoute: top(routes),
    topAirport,
    skippedBaseAirport,
    totalHours,
    early,
    late,
    freeDays,
    longest: longestFlight,
    longestPernocta,
    totalPernoctas,
    pernoctaIatas,
  };
}

function Metric({
  id,
  icon: Icon,
  label,
  value,
  detail,
  actionLabel,
  onAction,
  expanded,
  onToggle,
}) {
  const disclosureContent = (
    <>
      <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
        {detail}
      </p>
      {onAction && actionLabel && (
        <button
          type="button"
          onClick={onAction}
          className="mt-3 inline-flex min-h-10 items-center rounded-xl px-3 text-sm font-semibold text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/30"
        >
          {actionLabel} →
        </button>
      )}
    </>
  );

  return (
    <article
      className={`h-full min-h-32 overflow-hidden rounded-[18px] border border-black/[.06] bg-white dark:border-white/[.08] dark:bg-[#14171A] ${expanded ? "ring-1 ring-blue-300 dark:ring-blue-800" : ""}`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-label={`Más información sobre ${label}`}
        className="block min-h-32 w-full p-4 text-left transition hover:bg-blue-50/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 dark:hover:bg-blue-950/20"
      >
        <div className="flex items-center gap-2 text-slate-500">
          <Icon size={17} />
          <span className="text-xs font-semibold">{label}</span>
          <Info
            size={16}
            aria-hidden="true"
            className="ml-auto shrink-0 text-slate-400"
          />
        </div>
        <p className="mt-3 text-2xl font-semibold tracking-[-0.04em]">
          {value}
        </p>
      </button>
      {expanded && (
        <div
          id={`metric-info-${id}-desktop`}
          className="hidden border-t border-black/[.06] bg-slate-50/80 p-4 dark:border-white/[.08] dark:bg-white/[.03] lg:block"
        >
          {disclosureContent}
        </div>
      )}
      {expanded && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-5 backdrop-blur-[2px] lg:hidden"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onToggle();
          }}
        >
          <section
            id={`metric-info-${id}-compact`}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`metric-info-title-${id}`}
            onMouseDown={(event) => event.stopPropagation()}
            className="max-h-[min(88dvh,36rem)] w-full max-w-md overflow-y-auto rounded-[22px] border border-black/[.08] bg-white p-5 shadow-2xl dark:border-white/[.1] dark:bg-[#181B20]"
          >
            <header className="mb-4 flex items-start justify-between gap-4">
              <div className="flex items-center gap-2 text-slate-500">
                <Icon size={18} />
                <h2
                  id={`metric-info-title-${id}`}
                  className="text-sm font-semibold text-slate-800 dark:text-slate-100"
                >
                  {label}
                </h2>
              </div>
              <button
                type="button"
                onClick={onToggle}
                aria-label={`Cerrar información de ${label}`}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-black/[.06] dark:hover:bg-white/[.08]"
              >
                <X size={18} />
              </button>
            </header>
            <p className="mb-3 text-3xl font-semibold tracking-[-0.04em]">
              {value}
            </p>
            {disclosureContent}
          </section>
        </div>
      )}
    </article>
  );
}

function MapViewport({ destinations }) {
  const map = useMap();
  useEffect(() => {
    if (!destinations.length) return;
    if (destinations.length === 1) {
      map.setView([destinations[0].latitude, destinations[0].longitude], 5, {
        animate: false,
      });
      return;
    }
    map.fitBounds(
      destinations.map(({ latitude, longitude }) => [latitude, longitude]),
      { padding: [36, 36], maxZoom: 5, animate: false },
    );
  }, [destinations, map]);
  return null;
}

function DestinationMap({ destinations }) {
  if (!destinations.length)
    return (
      <div className="flex h-[300px] items-center justify-center rounded-[20px] border border-dashed border-black/[.1] bg-slate-50 text-center dark:border-white/[.12] dark:bg-white/[.03]">
        <div>
          <MapPin className="mx-auto text-slate-400" size={26} />
          <p className="mt-2 text-sm font-semibold">
            No hay destinos con coordenadas
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Los destinos seguirán apareciendo en la lista.
          </p>
        </div>
      </div>
    );
  return (
    <div className="relative z-0 overflow-hidden rounded-[20px] border border-black/[.06] bg-white shadow-sm dark:border-white/[.08] dark:bg-[#14171A]">
      <div className="flex items-center justify-between px-5 pb-3 pt-5">
        <div>
          <h2 className="font-semibold">Mapa de destinos</h2>
        </div>
        <MapPin className="text-[#176BFF]" size={19} />
      </div>
      <MapContainer
        center={[40, -3]}
        zoom={3}
        zoomControl={false}
        scrollWheelZoom={false}
        className="h-[300px] w-full sm:h-[360px]"
      >
        <ZoomControl position="bottomright" />
        <TileLayer
          attribution="&copy; OpenStreetMap"
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <MapViewport destinations={destinations} />
        {destinations.map((destination) => {
          const repeated = destination.count > 1;
          const marker = divIcon({
            className: "destination-marker",
            html: `<span class="destination-marker__pin ${repeated ? "destination-marker__pin--repeated" : ""}"><span>${destination.iata}</span>${repeated ? `<b>×${destination.count}</b>` : ""}</span>`,
            iconSize: [42, 42],
            iconAnchor: [21, 38],
          });
          return (
            <Marker
              key={destination.iata}
              position={[destination.latitude, destination.longitude]}
              icon={marker}
            >
              <Tooltip direction="top" offset={[0, -30]}>
                {destination.iata} · {destination.city} · {destination.count}{" "}
                {destination.count === 1 ? "vez" : "veces"}
              </Tooltip>
            </Marker>
          );
        })}
      </MapContainer>
    </div>
  );
}

export function SummaryView({
  schedule,
  schedulePeriod,
  timeZone,
  profile,
  onPeriodChange,
  restCodes = EMPTY_REST_CODES,
  onOpenFreeDays,
  reserveBottomNav = false,
}) {
  const period = schedulePeriod || getDateInTimeZone(timeZone);
  // Memoizado: calculateSummary devuelve un Map nuevo en cada llamada, así que
  // sin esto todas las dependencias derivadas cambian de identidad en cada
  // render y el efecto de coordenadas se dispara sin parar.
  const summary = useMemo(
    () =>
      calculateSummary(
        schedule.events || schedule,
        period,
        timeZone,
        profile?.base,
        restCodes,
      ),
    [schedule, period, timeZone, profile?.base, restCodes],
  );
  const average = summary.flights.length
    ? summary.totalHours / summary.flights.length
    : 0;
  const formatHours = (value) => {
    const totalMinutes = Math.round(value * 60);
    return `${String(Math.floor(totalMinutes / 60)).padStart(2, "0")}:${String(totalMinutes % 60).padStart(2, "0")}`;
  };
  const shortMonth = (month) =>
    new Intl.DateTimeFormat("es-ES", { month: "short" })
      .format(new Date(2000, month - 1, 1))
      .replace(".", "");
  const noData = !summary.events.length;
  const baseIata = String(profile?.base || "").toUpperCase();
  // Memoizado: es dependencia del efecto que carga las coordenadas.
  const destinationList = useMemo(
    () =>
      [...summary.destinationCounts.entries()]
        .filter(([destination]) => destination !== baseIata)
        .sort(
          (left, right) =>
            right[1] - left[1] || left[0].localeCompare(right[0]),
        ),
    [summary.destinationCounts, baseIata],
  );
  // Las coordenadas llegan en un CSV aparte, la primera vez que se abre el
  // resumen. Hasta entonces el mapa aparece sin marcadores.
  const [mappedDestinations, setMappedDestinations] = useState([]);
  const [openMetricId, setOpenMetricId] = useState(null);
  useEffect(() => {
    if (!openMetricId) return undefined;
    const previousOverflow = document.body.style.overflow;
    const isCompact =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(max-width: 1023px)").matches
        : window.innerWidth < 1024;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setOpenMetricId(null);
    };
    if (isCompact) document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      if (isCompact) document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [openMetricId]);
  useEffect(() => {
    let cancelled = false;
    Promise.all(
      destinationList.map(async ([iata, count]) => ({
        iata,
        count,
        city: getAirportCity(iata) || iata,
        ...(await getAirportCoordinates(iata)),
      })),
    )
      .then((destinations) => {
        if (cancelled) return;
        const conCoordenadas = destinations.filter(
          (destination) =>
            Number.isFinite(destination.latitude) &&
            Number.isFinite(destination.longitude),
        );
        // Solo se actualiza si de verdad cambia algo: guardar un array nuevo
        // con los mismos datos provoca un render (y con él, otro efecto).
        setMappedDestinations((anteriores) =>
          iguales(anteriores, conCoordenadas) ? anteriores : conCoordenadas,
        );
      })
      .catch((error) =>
        console.error("No se pudieron cargar las coordenadas", error),
      );
    return () => {
      cancelled = true;
    };
  }, [destinationList]);
  const moveMonth = (offset) => {
    const next = new Date(period.year, period.month - 1 + offset, 1);
    onPeriodChange({ month: next.getMonth() + 1, year: next.getFullYear() });
  };
  const toggleMetric = (id) => {
    setOpenMetricId((current) => (current === id ? null : id));
  };
  return (
    <div className={`mx-auto max-w-[1200px] px-4 pb-24 pt-5 sm:px-6 lg:px-8 ${reserveBottomNav ? "lg:pb-16" : "lg:pb-8"}`}>
      <header className="flex items-center justify-between gap-2 rounded-[20px] border border-black/[.06] bg-white p-3 dark:border-white/[.08] dark:bg-[#14171A] sm:px-5 sm:py-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[.16em] text-slate-400">
            Estadísticas
          </p>
          <h1 className="mt-1 whitespace-nowrap text-2xl font-semibold tracking-[-0.04em] sm:text-3xl">
            Resumen
          </h1>
        </div>
        <div className="inline-flex shrink-0 items-center gap-1 rounded-full border border-black/[.06] bg-slate-50 p-1 dark:border-white/[.08] dark:bg-white/[.04]">
          <button
            onClick={() => moveMonth(-1)}
            aria-label="Mes anterior"
            className="grid h-8 w-8 place-items-center rounded-full hover:bg-white dark:hover:bg-white/[.08] sm:h-9 sm:w-9"
          >
            <ChevronLeft size={19} />
          </button>
          <h2 className="min-w-[72px] text-center text-xs font-semibold capitalize sm:min-w-[150px] sm:text-base">
            <span className="sm:hidden">{shortPeriodLabel(period)}</span>
            <span className="hidden sm:inline">{periodLabel(period)}</span>
          </h2>
          <button
            onClick={() => moveMonth(1)}
            aria-label="Mes siguiente"
            className="grid h-8 w-8 place-items-center rounded-full hover:bg-white dark:hover:bg-white/[.08] sm:h-9 sm:w-9"
          >
            <ChevronRight size={19} />
          </button>
        </div>
      </header>
      {noData ? (
        <div className="mt-5 rounded-[20px] border border-dashed border-black/[.12] bg-white p-8 text-center dark:border-white/[.14] dark:bg-[#14171A]">
          <CalendarCheck2 className="mx-auto text-slate-400" size={28} />
          <p className="mt-3 font-semibold">
            No hay eventos en esta programación
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Importa una programación para ver sus estadísticas.
          </p>
        </div>
      ) : (
        <>
          <section
            aria-label="Estadísticas mensuales"
            className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4"
          >
            <Metric
              id="hours"
              icon={Clock3}
              label="Horas"
              value={formatHours(summary.totalHours)}
              detail="Total de horas de vuelo acumuladas en este periodo."
              expanded={openMetricId === "hours"}
              onToggle={() => toggleMetric("hours")}
            />
            <Metric
              id="free-days"
              icon={CalendarCheck2}
              label="Días libres"
              value={summary.freeDays}
              detail="Sin vuelos, cursos ni guardias; incluye vacaciones y descansos"
              actionLabel="Ver el detalle"
              onAction={onOpenFreeDays}
              expanded={openMetricId === "free-days"}
              onToggle={() => toggleMetric("free-days")}
            />
            <Metric
              id="flights"
              icon={Plane}
              label="Vuelos"
              value={summary.flights.length}
              detail={`${summary.routes.size} rutas distintas`}
              expanded={openMetricId === "flights"}
              onToggle={() => toggleMetric("flights")}
            />
            <Metric
              id="early"
              icon={AlarmClock}
              label="Madrugones"
              value={summary.early}
              detail="Antes de 08:00"
              expanded={openMetricId === "early"}
              onToggle={() => toggleMetric("early")}
            />
            <Metric
              id="late"
              icon={Moon}
              label="Llegadas tarde"
              value={summary.late}
              detail="Después de las 23:00 o de madrugada"
              expanded={openMetricId === "late"}
              onToggle={() => toggleMetric("late")}
            />
            <Metric
              id="longest-flight"
              icon={Timer}
              label="Vuelo más largo"
              value={formatHours(summary.longest)}
              detail={`Media: ${formatHours(average)}`}
              expanded={openMetricId === "longest-flight"}
              onToggle={() => toggleMetric("longest-flight")}
            />
            <Metric
              id="total-pernoctas"
              icon={MapPin}
              label="Pernoctas fuera de base"
              value={summary.totalPernoctas}
              detail={
                summary.pernoctaIatas.length
                  ? summary.pernoctaIatas.join(" · ")
                  : "Sin pernoctas fuera de la base"
              }
              expanded={openMetricId === "total-pernoctas"}
              onToggle={() => toggleMetric("total-pernoctas")}
            />
            <Metric
              id="longest-pernocta"
              icon={BedDouble}
              label="Pernocta más larga"
              value={
                summary.longestPernocta
                  ? formatHours(summary.longestPernocta.hours)
                  : "00:00"
              }
              detail={
                summary.longestPernocta
                  ? `${summary.longestPernocta.city} · ${summary.longestPernocta.iata} · noche del ${summary.longestPernocta.day} ${shortMonth(summary.longestPernocta.month)}`
                  : "Sin pernoctas fuera de la base"
              }
              expanded={openMetricId === "longest-pernocta"}
              onToggle={() => toggleMetric("longest-pernocta")}
            />
          </section>
          <section className="mt-5">
            <DestinationMap destinations={mappedDestinations} />
          </section>
          {/* Destination chips are represented directly by the map markers. */}
          {false && (
            <section className="mt-6 grid gap-4 lg:grid-cols-2">
              <div className="rounded-[20px] border border-black/[.06] bg-white p-5 dark:border-white/[.08] dark:bg-[#14171A]">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold">Destinos</h2>
                    <p className="mt-1 text-xs text-slate-500">
                      Sin contar tu base
                    </p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-500 dark:bg-white/[.08]">
                    {destinationList.length} destinos
                  </span>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {destinationList.length ? (
                    destinationList.map(([destination, count]) => (
                      <span
                        key={destination}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs font-semibold ${count > 1 ? "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-100" : "border-black/[.06] bg-slate-50 text-slate-500 dark:border-white/[.08] dark:bg-white/[.05]"}`}
                      >
                        {destination}
                        {count > 1 && (
                          <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            ×{count}
                          </span>
                        )}
                      </span>
                    ))
                  ) : (
                    <p className="py-3 text-sm text-slate-500">
                      No hay destinos fuera de la base este mes.
                    </p>
                  )}
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
