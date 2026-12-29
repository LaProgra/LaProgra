import { useMemo, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { CalendarView } from "./app/calendarView";
import { getAirportTimeZone } from "../importers";
import { getDateInTimeZone } from "../lib/timeZone";

// El PIN viaja en claro (TLS) y lo valida la base de datos. Antes se mandaba
// el SHA-256 del PIN: quien lo viera en la red entraba sin conocerlo.
async function verifyCalendar(username, pin) {
  const response = await fetch(
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/public-calendar`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, pin }),
    },
  );
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(body.error || "No se puede mostrar este calendario.");
  return body;
}

export function PublicCalendar({ username }) {
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [data, setData] = useState(null);
  const [schedulePeriod, setSchedulePeriod] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showSlabTimes, setShowSlabTimes] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    if (pin.length !== 8) return setError("Introduce un PIN de 8 dígitos.");
    setLoading(true);
    setError("");
    try {
      const calendarData = await verifyCalendar(username, pin);
      const displayTimeZone =
        calendarData.timeZone === "base"
          ? getAirportTimeZone(calendarData.profile.base)
          : calendarData.timeZone || "UTC";
      const today = getDateInTimeZone(displayTimeZone);
      setData(calendarData);
      setSchedulePeriod({ month: today.month, year: today.year });
    } catch (verifyError) {
      setError(verifyError.message);
    } finally {
      setLoading(false);
    }
  };
  const timeZone =
    data?.timeZone === "base"
      ? getAirportTimeZone(data.profile.base)
      : data?.timeZone || "UTC";
  const calendarEvents = useMemo(() => {
    if (!Array.isArray(data?.events)) return data?.events || {};
    return data.events.reduce((eventsByDay, event) => {
      const day = String(event.day || 1);
      (eventsByDay[day] ||= []).push(event);
      return eventsByDay;
    }, {});
  }, [data?.events]);

  if (!data)
    return (
      <main className="grid min-h-screen place-items-center bg-[#F5F6F8] px-5 text-slate-950">
        <form
          onSubmit={submit}
          className="w-full max-w-sm rounded-[22px] bg-white p-6 shadow-sm"
        >
          <h1 className="text-2xl font-semibold">Calendario de @{username}</h1>
          <p className="mt-2 text-sm text-slate-500">
            Introduce el PIN para continuar.
          </p>
          <div className="relative mt-5">
            <input
              autoFocus
              type={showPin ? "text" : "password"}
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
              className="min-h-12 w-full rounded-[12px] border border-black/10 px-3 pr-12 text-center text-xl tracking-[.4em] outline-none focus:border-blue-500"
              aria-label="PIN"
            />
            <button
              type="button"
              onClick={() => setShowPin((visible) => !visible)}
              aria-label={showPin ? "Ocultar PIN" : "Mostrar PIN"}
              aria-pressed={showPin}
              className="absolute inset-y-0 right-1 grid w-10 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              {showPin ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>
          <button
            disabled={loading}
            className="mt-4 min-h-11 w-full rounded-[12px] bg-[#176BFF] font-semibold text-white disabled:opacity-60"
          >
            {loading ? "Comprobando…" : "Ver calendario"}
          </button>
          {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
        </form>
      </main>
    );
  return (
    <div className="min-h-screen bg-[#F5F6F8] text-slate-950">
      <CalendarView
        theme="light"
        profile={data.profile}
        schedule={{ events: calendarEvents, period: schedulePeriod }}
        timeZone={timeZone}
        onPeriodChange={setSchedulePeriod}
        includeManualEventsInPdf={data.includeManualEventsInPdf}
        showRestDayEvents={data.showRestDayEvents}
        showSlabTimes={showSlabTimes}
        onToggleSlabTimes={() => setShowSlabTimes((current) => !current)}
        readOnly
      />
    </div>
  );
}