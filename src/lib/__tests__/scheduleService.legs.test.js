import { beforeEach, describe, expect, it, vi } from "vitest";

// Cliente de Supabase de mentira: registra las llamadas y devuelve lo que cada
// test necesite. Es suficiente porque lo que se prueba es el contrato de
// schedule_event_legs, no PostgREST.
const calls = [];
let responses = {};

vi.mock("../supabaseClient", () => ({
  supabase: {
    from(table) {
      const call = { table, operation: null, payload: null, select: null, filters: [] };
      calls.push(call);
      const builder = {
        delete() {
          call.operation = "delete";
          return builder;
        },
        select(columns) {
          call.select = columns;
          return builder;
        },
        eq(column, value) {
          call.filters.push([column, value]);
          return builder;
        },
        or() {
          return builder;
        },
        order(column) {
          call.order = column;
          return builder;
        },
        range(from, to) {
          call.ranges = [...(call.ranges || []), [from, to]];
          return builder;
        },
        insert(payload) {
          call.operation = "insert";
          call.payload = payload;
          return builder;
        },
        single: async () => ({ data: responses.single?.[call.table] ?? null, error: null }),
        then(resolve) {
          const [from, to] = call.ranges?.at(-1) || [0, 999];
          const source = responses.pages?.[call.table];
          const result = source
            ? { data: source.slice(from, to + 1), error: null }
            : responses[call.table] ?? { data: null, error: null };
          return Promise.resolve(result).then(resolve);
        },
      };
      return builder;
    },
  },
}));

const { saveScheduleEvents, saveAdditionalScheduleEvents, loadScheduleEvents } = await import(
  "../scheduleService"
);

const llamadasA = (table) => calls.filter((call) => call.table === table);

beforeEach(() => {
  calls.length = 0;
  responses = {};
});

describe("schedule_event_legs", () => {
  it("guarda una pierna por cada vuelo importado", async () => {
    responses.schedule_events = { data: [{ id: "evento-1" }], error: null };

    await saveScheduleEvents("usuario-1", {
      7: [
        {
          month: 10, year: 2026, label: "FNC-LIS", desc: "", type: "duty",
          flightNumber: "WT131", startsAt: "2026-10-07T10:00:00.000Z",
          endsAt: "2026-10-07T12:30:00.000Z", firmaAt: "2026-10-07T09:30:00.000Z",
          legs: [{
            sequence: 1, flightNumber: "WT131", originIata: "FNC", destinationIata: "LIS",
            departureAt: "2026-10-07T10:00:00.000Z", arrivalAt: "2026-10-07T12:30:00.000Z",
          }],
        },
      ],
      8: [
        {
          month: 10, year: 2026, label: "V", desc: "", type: "rest",
          flightNumber: "", startsAt: null, endsAt: null, legs: [],
        },
      ],
    });

    const inserts = llamadasA("schedule_event_legs");
    expect(inserts).toHaveLength(1);
    expect(inserts[0].payload).toEqual([
      {
        schedule_event_id: "evento-1",
        sequence: 1,
        flight_number: "WT131",
        origin_iata: "FNC",
        destination_iata: "LIS",
        departure_at: "2026-10-07T10:00:00.000Z",
        arrival_at: "2026-10-07T12:30:00.000Z",
      },
    ]);
  });

  it("no escribe nada en schedule_event_legs si no hay vuelos", async () => {
    responses.schedule_events = { data: [{ id: "evento-1" }], error: null };

    await saveScheduleEvents("usuario-1", {
      8: [{ month: 10, year: 2026, label: "V", desc: "", type: "rest", legs: [] }],
    });

    expect(llamadasA("schedule_event_legs")).toHaveLength(0);
  });

  it("empareja cada pierna con la fila que le toca", async () => {
    // Dos eventos insertados en orden; el segundo es el vuelo.
    responses.schedule_events = { data: [{ id: "dia-libre" }, { id: "vuelo" }], error: null };

    await saveScheduleEvents("usuario-1", {
      1: [{ month: 11, year: 2026, label: "L", type: "rest", legs: [] }],
      2: [{
        month: 11, year: 2026, label: "MAD-BCN", type: "duty", flightNumber: "IB1",
        startsAt: "2026-11-02T08:00:00.000Z", endsAt: "2026-11-02T09:00:00.000Z",
        legs: [{
          sequence: 1, originIata: "MAD", destinationIata: "BCN",
          departureAt: "2026-11-02T08:00:00.000Z", arrivalAt: "2026-11-02T09:00:00.000Z",
        }],
      }],
    });

    expect(llamadasA("schedule_event_legs")[0].payload[0]).toMatchObject({
      schedule_event_id: "vuelo",
      origin_iata: "MAD",
      destination_iata: "BCN",
    });
  });

  it("en la importación adicional solo enlaza las filas nuevas", async () => {
    responses.schedule_events = { data: [{ id: "nuevo" }], error: null };

    await saveAdditionalScheduleEvents("usuario-1", {
      5: [{
        month: 12, year: 2026, label: "MAD-PMI", type: "duty", flightNumber: "WT9",
        startsAt: "2026-12-05T08:00:00.000Z", endsAt: "2026-12-05T09:00:00.000Z",
        legs: [{
          sequence: 1, originIata: "MAD", destinationIata: "PMI",
          departureAt: "2026-12-05T08:00:00.000Z", arrivalAt: "2026-12-05T09:00:00.000Z",
        }],
      }],
    });

    expect(llamadasA("schedule_event_legs")[0].payload).toHaveLength(1);
    expect(llamadasA("schedule_event_legs")[0].payload[0].schedule_event_id).toBe("nuevo");
  });

  it("pide todas las páginas: PostgREST corta en 1000 filas", async () => {
    // 2 500 eventos: el caso de quien lleva más de un año de programación.
    responses.pages = {
      schedule_events: Array.from({ length: 2500 }, (_, index) => ({
        id: `e-${String(index).padStart(4, "0")}`,
        day: (index % 28) + 1, month: 1, year: 2027,
        label: "V", description: "", starts_at: null, ends_at: null,
        type: "rest", flight_number: null, situated: false, firma_at: null,
        schedule_event_legs: [],
      })),
    };

    const { events } = await loadScheduleEvents("usuario-1");
    const total = Object.values(events).flat().length;

    expect(total).toBe(2500);
    expect(llamadasA("schedule_events").map((call) => call.ranges.at(-1))).toEqual([
      [0, 999], [1000, 1999], [2000, 2999],
    ]);
  });

  it("se queda con una sola página si hay menos de 1000 filas", async () => {
    responses.pages = {
      schedule_events: [{ day: 1, month: 1, year: 2027, label: "V", schedule_event_legs: [] }],
    };

    await loadScheduleEvents("usuario-1");
    expect(llamadasA("schedule_events")).toHaveLength(1);
  });

  it("lee las piernas guardadas y las ordena por secuencia", async () => {
    responses.schedule_events = {
      data: [{
        day: 7, month: 10, year: 2026, label: "MAD-BCN", description: "",
        starts_at: "2026-10-07T08:00:00.000Z", ends_at: "2026-10-07T09:00:00.000Z",
        type: "duty", flight_number: "IB1", situated: false, firma_at: null,
        schedule_event_legs: [
          { sequence: 2, flight_number: "IB2", origin_iata: "BCN", destination_iata: "MAD", departure_at: "2026-10-07T12:00:00.000Z", arrival_at: "2026-10-07T13:00:00.000Z" },
          { sequence: 1, flight_number: "IB1", origin_iata: "MAD", destination_iata: "BCN", departure_at: "2026-10-07T08:00:00.000Z", arrival_at: "2026-10-07T09:00:00.000Z" },
        ],
      }],
      error: null,
    };

    const { events } = await loadScheduleEvents("usuario-1");
    expect(events[7][0].legs.map((leg) => leg.sequence)).toEqual([1, 2]);
    expect(events[7][0].legs[0]).toMatchObject({
      originIata: "MAD", destinationIata: "BCN", flightNumber: "IB1",
    });
    // Y la consulta pide la relación anidada.
    expect(llamadasA("schedule_events")[0].select).toContain("schedule_event_legs");
  });
});
