import { describe, expect, it } from "vitest";
import {
  describeHoursBadge,
  describeTimeZone,
  describeTimeZonePreference,
  formatTimeForPreference,
  getDayOffsetForPreference,
  getEventDestinationTimeZone,
  getEventOriginTimeZone,
  getZoneForDisplay,
  isLocalMode,
} from "../displayTime";
import { getAirportTimeZone } from "../airports";
import { getDisplayTimeZone } from "../timeZone";

// Zonas reales de la tabla de aeropuertos.
const MAD = "Europe/Madrid";
const BRU = "Europe/Brussels";
const LGW = "Europe/London";

// El vuelo 1080 del calendario de Vueling: BCN-BRU. Sale a las 13:24 UTC
// (14:24 en Madrid y en Bruselas, que van iguales) y llega a las 15:26 UTC
// (16:26 en las dos). Madrid y Bruselas cambian de hora el mismo día, así que
// en este vuelo "base" y "local" coinciden: el caso que las distingue es
// Londres, que va una hora por detrás.
const vuelo = {
  label: "BCN-BRU",
  startsAt: "2026-12-02T13:24:00.000Z",
  endsAt: "2026-12-02T15:26:00.000Z",
  legs: [
    {
      sequence: 1,
      originIata: "BCN",
      destinationIata: "BRU",
      departureAt: "2026-12-02T13:24:00.000Z",
      arrivalAt: "2026-12-02T15:26:00.000Z",
    },
  ],
};

describe("zonas de origen y destino", () => {
  it("las saca de las piernas del vuelo", () => {
    expect(getEventOriginTimeZone(vuelo)).toBe(MAD);
    expect(getEventDestinationTimeZone(vuelo)).toBe(BRU);
  });

  it("si no hay piernas, las saca del label", () => {
    expect(getEventOriginTimeZone({ label: "BCN-BRU" })).toBe(MAD);
    expect(getEventDestinationTimeZone({ label: "BCN-BRU" })).toBe(BRU);
  });

  it("devuelve vacío si no hay forma de saberlo", () => {
    expect(getEventOriginTimeZone({ label: "CURSO" })).toBe("");
    expect(getEventDestinationTimeZone({})).toBe("");
  });
});

describe("formatear según el uso horario elegido", () => {
  it("en base, todas las horas en la zona de la base", () => {
    expect(
      formatTimeForPreference(vuelo.startsAt, "base", MAD, vuelo, "salida"),
    ).toBe("14:24");
    expect(
      formatTimeForPreference(vuelo.endsAt, "base", MAD, vuelo, "llegada"),
    ).toBe("16:26");
  });

  it("en UTC, todas en UTC", () => {
    expect(
      formatTimeForPreference(vuelo.startsAt, "UTC", "UTC", vuelo, "salida"),
    ).toBe("13:24");
  });

  it("en otro, todas en la zona elegida", () => {
    expect(
      formatTimeForPreference(
        vuelo.endsAt,
        "America/New_York",
        "America/New_York",
        vuelo,
        "llegada",
      ),
    ).toBe("10:26");
  });

  it("en local, la salida en el origen y la llegada en el destino", () => {
    // España y Bélgica van igual en diciembre, así que aquí coinciden; el test
    // que de verdad distingue es el de Londres.
    expect(
      formatTimeForPreference(vuelo.startsAt, "local", MAD, vuelo, "salida"),
    ).toBe("14:24");
    expect(
      formatTimeForPreference(vuelo.endsAt, "local", MAD, vuelo, "llegada"),
    ).toBe("16:26");
  });

  it("en local distingue de verdad las zonas: BCN-LGW", () => {
    const londres = {
      label: "BCN-LGW",
      startsAt: "2026-12-03T16:05:00.000Z",
      endsAt: "2026-12-03T18:20:00.000Z",
    };
    // Madrid va una hora por delante de Londres en diciembre.
    expect(
      formatTimeForPreference(londres.startsAt, "local", MAD, londres, "salida"),
    ).toBe("17:05");
    expect(
      formatTimeForPreference(londres.endsAt, "local", MAD, londres, "llegada"),
    ).toBe("18:20");
    // En base, las dos en hora de Madrid.
    expect(
      formatTimeForPreference(londres.startsAt, "base", MAD, londres, "salida"),
    ).toBe("17:05");
    expect(
      formatTimeForPreference(londres.endsAt, "base", MAD, londres, "llegada"),
    ).toBe("19:20");
  });

  it("sin aeropuerto en la tabla, cae a la zona de la vista", () => {
    expect(
      formatTimeForPreference(
        vuelo.startsAt,
        "local",
        MAD,
        { label: "ZZZ-BRU" },
        "salida",
      ),
    ).toBe("14:24");
  });
});

describe("qué zona se está viendo", () => {
  it("en local, cada momento en su aeropuerto", () => {
    expect(getZoneForDisplay(vuelo, "salida", "local", MAD)).toBe(MAD);
    expect(getZoneForDisplay(vuelo, "llegada", "local", MAD)).toBe(BRU);
    expect(getZoneForDisplay(vuelo, "firma", "local", MAD)).toBe(MAD);
  });

  it("en base, la de la base para todo", () => {
    expect(getZoneForDisplay(vuelo, "llegada", "base", MAD)).toBe(MAD);
  });
});

describe("indicador +1D", () => {
  it("en local, un vuelo que llega al día siguiente en el destino", () => {
    // Sale de Madrid a las 23:30 del día 2 y llega a Londres a las 00:30 del
    // día 3 (hora de Londres), que en Madrid son la 01:30.
    const nocturno = {
      label: "MAD-LGW",
      startsAt: "2026-12-02T22:30:00.000Z",
      endsAt: "2026-12-03T00:30:00.000Z",
    };
    expect(getDayOffsetForPreference(nocturno, "local", MAD)).toBe("+1D");
  });

  it("no añade nada si es el mismo día", () => {
    expect(getDayOffsetForPreference(vuelo, "local", MAD)).toBe("");
  });
});

describe("nombres legibles", () => {
  it("da una ciudad y el desfase, no una ruta de zona", () => {
    expect(describeTimeZone(MAD, new Date("2026-12-02T12:00:00Z"))).toBe(
      "Madrid (UTC + 1)",
    );
    // UTC se queda en "UTC": añadirle "(UTC+0)" sería ruido.
    expect(describeTimeZone("UTC", new Date("2026-12-02T12:00:00Z"))).toBe("UTC");
    expect(describeTimeZone(LGW, new Date("2026-12-02T12:00:00Z"))).toBe(
      "Londres (UTC + 0)",
    );
  });

  it("en verano el desfase cambia", () => {
    expect(describeTimeZone(MAD, new Date("2026-07-02T12:00:00Z"))).toBe(
      "Madrid (UTC + 2)",
    );
  });
});

describe("resumen de la preferencia", () => {
  it("base enseña la base y su zona", () => {
    const r = describeTimeZonePreference("base", {
      baseIata: "BCN",
      baseTimeZone: MAD,
      displayTimeZone: MAD,
    });
    expect(r.mode).toBe("base");
    expect(r.title).toContain("BCN");
    expect(r.title).toContain("Madrid");
    expect(r.detail).toBe("Hora de la base");
  });

  it("local no promete una sola zona", () => {
    const r = describeTimeZonePreference("local", { baseIata: "BCN" });
    expect(r.mode).toBe("local");
    expect(r.detail).toBe("Cada hora en el sitio donde ocurre");
  });

  it("UTC se identifica como UTC", () => {
    expect(describeTimeZonePreference("UTC", {}).mode).toBe("UTC");
  });

  it("otro enseña la zona elegida", () => {
    const r = describeTimeZonePreference("America/New_York", {
      displayTimeZone: "America/New_York",
    });
    expect(r.mode).toBe("custom");
    expect(r.title).toContain("Nueva York");
  });

  it("reconoce el modo local sin importar mayúsculas", () => {
    expect(isLocalMode("local")).toBe(true);
    expect(isLocalMode("LOCAL")).toBe(true);
    expect(isLocalMode("base")).toBe(false);
  });
});

describe("galleta del modal", () => {
  const firma = {
    ...vuelo,
    firmaAt: "2026-12-02T12:40:00.000Z",
  };

  it("en base, una frase corta con ciudad y desfase", () => {
    expect(
      describeHoursBadge(firma, "base", {
        baseIata: "BCN",
        displayTimeZone: MAD,
      }),
    ).toBe("Horario de Madrid (UTC + 1)");
  });

  it("no repite el código de la base ni añade una segunda línea", () => {
    const badge = describeHoursBadge(firma, "base", {
      baseIata: "BCN",
      displayTimeZone: MAD,
    });
    expect(badge).not.toContain("BCN");
    expect(badge).not.toContain("Hora de la base");
    expect(badge.split("\n")).toHaveLength(1);
  });

  it("en UTC lo dice sin adornos", () => {
    expect(describeHoursBadge(firma, "UTC", { displayTimeZone: "UTC" })).toBe(
      "Horario de UTC",
    );
  });

  it("en otro, la zona elegida", () => {
    expect(
      describeHoursBadge(firma, "America/New_York", {
        displayTimeZone: "America/New_York",
      }),
    ).toBe("Horario de Nueva York (UTC - 5)");
  });

  it("en local no nombra ciudad: cada hora va en la de su aeropuerto", () => {
    // Decir "Madrid" en un BCN-LGW daría a entender que la llegada (Londres)
    // también es de Madrid. Es la convención de los billetes de avión.
    const badge = describeHoursBadge(firma, "local", { displayTimeZone: MAD });
    expect(badge).toBe("Horario local");
    expect(badge).not.toContain("Madrid");
    expect(badge).not.toContain("UTC");
  });

  it("en local sin firma tampoco nombra ciudad", () => {
    expect(
      describeHoursBadge(vuelo, "local", {
        baseIata: "BCN",
        baseTimeZone: MAD,
        displayTimeZone: MAD,
      }),
    ).toBe("Horario local");
  });

  it("en verano el desfase cambia", () => {
    const verano = { ...firma, firmaAt: "2026-07-02T12:40:00.000Z" };
    const badge = describeHoursBadge(verano, "base", { displayTimeZone: MAD });
    expect(badge).toBe("Horario de Madrid (UTC + 2)");
  });

  it("no depende de que el evento tenga firma para no romperse", () => {
    expect(describeHoursBadge({}, "base", { displayTimeZone: MAD })).toBe(
      "Horario de Madrid (UTC + 1)",
    );
  });
});

describe("cambiar la base en Ajustes", () => {
  // Lo que hace App.jsx con el perfil: base -> zona -> zona de la vista.
  // El evento se guarda como instantes UTC, así que cambiar de base no puede
  // mover nada guardado; solo cómo se leen las horas.
  const cadena = (base) =>
    getDisplayTimeZone("base", getAirportTimeZone(base));

  it("la base nueva manda en las horas de Base", () => {
    expect(cadena("BCN")).toBe("Europe/Madrid");
    expect(cadena("LPA")).toBe("Atlantic/Canary");
    expect(cadena("TFN")).toBe("Atlantic/Canary");
    expect(cadena("LGW")).toBe("Europe/London");
  });

  it("la galleta sigue a la base nueva", () => {
    expect(
      describeHoursBadge(vuelo, "base", {
        baseIata: "LPA",
        displayTimeZone: cadena("LPA"),
      }),
    ).toBe("Horario de Canarias (UTC + 0)");
  });
});
