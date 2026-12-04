import { describe, expect, it } from "vitest";
import {
  VUELING_CODES,
  classifyVuelingCode,
  explainVuelingCode,
  unclassifiedVuelingCodes,
} from "../vuelingCodes";

// La tabla sale de vlg_codes.csv, el listado de códigos que dio Vueling.
// Estos tests vigilan dos cosas: que el CSV se lea entero y que ningún código
// acabe como "duty" por no haberlo mirado.

describe("tabla de códigos de Vueling", () => {
  it("lee el CSV completo, incluida la Ñ y las tildes", () => {
    expect(VUELING_CODES.size).toBe(43);
    expect(explainVuelingCode("PAT")).toBe("Permiso de paternidad");
    expect(explainVuelingCode("REU")).toBe("Reunion");
    expect(explainVuelingCode("NVAC")).toBe("Día de vacaciones compensable");
  });

  it("no arrastra el BOM ni el retorno de carro del fichero original", () => {
    expect([...VUELING_CODES.keys()]).not.toContain("\uFEFFIDENT");
    expect([...VUELING_CODES.keys()].every((code) => !code.includes("\r"))).toBe(
      true,
    );
  });

  it("acepta el código en minúsculas, como viene alguno en el CSV", () => {
    // El CSV trae "k" en minúscula; el PDF la puede traer de cualquier forma.
    expect(classifyVuelingCode("k")).toBe(classifyVuelingCode("K"));
    expect(explainVuelingCode("k")).toBe("Annual route check 2Y (Trainee)");
  });
});

describe("clasificación de días libres", () => {
  // Son las que antes se colaban como trabajadas y robaban días libres.
  const diasLibres = [
    ["F", "Franco"],
    ["F2", "Franco"],
    ["EF", "Franco Ex ruta"],
    ["S", "Swap"],
    ["LOF4", "EBT Module 4, día compensatorio"],
    ["LOF5", "EBT Module 5, día compensatorio"],
    ["NVAC", "Vacaciones compensables"],
    ["AOFF", "Día libre anual"],
    ["OFF", "Día libre"],
    ["FR", "Servicio de franco"],
    ["SROF", "ROFF ganado en subasta"],
    ["NROF", "ROFF no ganado en subasta"],
    ["XSOF", "Libre navidad"],
    ["VAC", "Vacaciones forzosas"],
    ["RVAC", "Vacaciones voluntarias"],
    ["VPER", "Permiso voluntario"],
    ["ZPER", "Permiso forzoso"],
    ["PAT", "Permiso de paternidad"],
  ];

  it.each(diasLibres)("%s (%s) descansa", (code) => {
    expect(classifyVuelingCode(code)).toBe("rest");
  });
});

describe("clasificación de trabajo", () => {
  it("la formación y el eLearning son training, no duty", () => {
    ["ART", "EVAL", "SIMR", "SBTL", "SBTO", "FOS", "REU", "LMSQ", "LMCC"].forEach(
      (code) => {
        expect(classifyVuelingCode(code), code).toBe("training");
      },
    );
  });

  it("las guardias son reserva", () => {
    ["SBY", "OSBY", "3SBY"].forEach((code) => {
      expect(classifyVuelingCode(code), code).toBe("reserve");
    });
  });

  it("un código desconocido cae en duty, nunca en libre", () => {
    // Es lo conservador: un día de más trabajado se ve y se corrige; uno de
    // menos libre pasa desapercibido.
    expect(classifyVuelingCode("ZZZZ")).toBe("duty");
    expect(classifyVuelingCode("")).toBe("duty");
    expect(classifyVuelingCode(null)).toBe("duty");
  });
});

describe("códigos del CSV sin clasificar", () => {
  it("no queda ninguno pendiente", () => {
    // Si esta lista deja de estar vacía es que se amplió el CSV con códigos
    // nuevos: hay que decidir a conciencia qué son antes de dejarlos en "duty".
    expect(unclassifiedVuelingCodes()).toEqual([]);
  });
});
