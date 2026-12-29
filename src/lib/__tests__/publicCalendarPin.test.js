import { describe, expect, it, vi, beforeEach } from "vitest";

// El hash y la sal del PIN no pueden salir del servidor. Este test fija esa
// propiedad mirando la consulta que se construye, porque un `select("*")` en
// `loadProfile` volvería a mandar el hash al navegador sin que nada fallara.
const calls = [];

vi.mock("../supabaseClient", () => {
  const builder = {
    select(columns) {
      calls.push({ op: "select", columns });
      return builder;
    },
    eq() {
      return builder;
    },
    upsert(payload) {
      calls.push({ op: "upsert", table: "profiles", payload });
      return Promise.resolve({ data: null, error: null });
    },
    maybeSingle: async () => ({
      data: {
        id: "u1",
        airline: "Iberia",
        base: "MAD",
        base_city: "Madrid",
        username: "bea",
        display_time_zone: "base",
        include_manual_events_in_pdf: true,
        public_calendar_enabled: true,
        show_rest_day_events: false,
        activity_palette: 2,
        friend_activity_colors: { f1: "#abcdef" },
        has_public_calendar_pin: true,
      },
      error: null,
    }),
    then(resolve) {
      return Promise.resolve({ data: null, error: null }).then(resolve);
    },
  };

  return {
    supabase: {
      from: (table) => {
        calls.push({ op: "from", table });
        return builder;
      },
      rpc: async (name, args) => {
        calls.push({ op: "rpc", name, args });
        return { data: null, error: null };
      },
    },
  };
});

const { loadProfile, setPublicCalendarPin, saveProfile } = await import("../scheduleService");

beforeEach(() => {
  calls.length = 0;
});

describe("el PIN no viaja al cliente", () => {
  it("loadProfile no pide el hash ni la sal", async () => {
    await loadProfile("u1");

    const select = calls.find((call) => call.op === "select");
    expect(select.columns).not.toContain("public_calendar_pin_hash");
    expect(select.columns).not.toContain("public_calendar_pin_salt");
    expect(select.columns).not.toBe("*");
    expect(select.columns).toContain("has_public_calendar_pin");
    expect(select.columns).toContain("activity_palette");
    expect(select.columns).toContain("friend_activity_colors");
  });

  it("loadProfile devuelve un booleano, no el hash", async () => {
    const profile = await loadProfile("u1");

    expect(profile.hasPublicCalendarPin).toBe(true);
    expect(profile.activityPalette).toBe(2);
    expect(profile.friendActivityColors).toEqual({ f1: "#abcdef" });
    expect(profile).not.toHaveProperty("public_calendar_pin_hash");
    expect(profile).not.toHaveProperty("has_public_calendar_pin");
  });

  it("saveProfile no escribe el hash aunque el perfil lo traiga", async () => {
    // Antes el cliente mandaba el hash en cada guardado del perfil. Ahora el
    // hash solo lo pone la RPC; un valor colado en el objeto no debe viajar.
    await saveProfile("u1", {
      username: "bea",
      airline: "Iberia",
      base: "MAD",
      publicCalendarPinHash: "hash-colado",
    });

    const escritura = calls.find((call) => call.op === "upsert");
    expect(escritura.payload).not.toHaveProperty("public_calendar_pin_hash");
    expect(JSON.stringify(escritura.payload)).not.toContain("hash-colado");
  });

  it("guarda la paleta propia y solo colores hexadecimales de amistades", async () => {
    await saveProfile("u1", {
      username: "bea",
      activityPalette: 2,
      friendActivityColors: { f1: "#abcdef", f2: "red" },
    });

    const escritura = calls.find((call) => call.op === "upsert");
    expect(escritura.payload.activity_palette).toBe(2);
    expect(escritura.payload.friend_activity_colors).toEqual({ f1: "#abcdef" });
  });

  it("el PIN se manda a la RPC, no un hash", async () => {
    await setPublicCalendarPin("12345678");

    const rpc = calls.find((call) => call.op === "rpc");
    expect(rpc.name).toBe("set_public_calendar_pin");
    expect(rpc.args.new_pin).toBe("12345678");
  });
});
