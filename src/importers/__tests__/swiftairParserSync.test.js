import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// El parser vive en un solo fichero y la Edge Function usa una copia generada.
// Este test es lo que impide que las dos se separen: si alguien edita la copia
// (o la fuente sin regenerar), falla aquí.

const raiz = new URL("../../../", import.meta.url);
const fuente = readFileSync(new URL("src/importers/swiftairParser.js", raiz), "utf8");
const copia = readFileSync(new URL("supabase/functions/swiftair-sync/swiftairParser.js", raiz), "utf8");
const puente = readFileSync(new URL("supabase/functions/swiftair-sync/swiftairParser.ts", raiz), "utf8");

describe("copia del parser para la Edge Function", () => {
  it("está al día con la fuente única", () => {
    // El generador quita el // @ts-check de la primera línea y antepone una
    // cabecera; el resto debe ser idéntico.
    const cuerpoFuente = fuente.replace(/^\/\/ @ts-check\n/, "");
    const inicio = copia.indexOf(cuerpoFuente.slice(0, 60));

    expect(inicio).toBeGreaterThan(0);
    expect(copia.slice(inicio)).toBe(cuerpoFuente);
  });

  it("la copia avisa de que es generada", () => {
    expect(copia.startsWith("// GENERADO")).toBe(true);
    expect(copia).toContain("npm run build:edge-parser");
    expect(puente.startsWith("// GENERADO")).toBe(true);
  });

  it("el puente .ts solo reexporta, no duplica implementación", () => {
    // Deno necesita un módulo ES; el puente es lo que importa index.ts.
    // Debe cargar la copia generada, sea con import estático o dinámico.
    expect(puente).toContain('"./swiftairParser.js"');
    expect(puente).not.toContain("function importSwiftairSchedule");
    expect(puente).not.toContain("function parseVEvents");
    expect(puente.length).toBeLessThan(4000);
  });

  it("la Edge Function ya no contiene su propia copia del parser", () => {
    const edge = readFileSync(new URL("supabase/functions/swiftair-sync/index.ts", raiz), "utf8");

    ["parseVEvents", "classifySwiftairEvent", "parseReportingTime", "normalizeFlightNumber"].forEach((fn) => {
      expect(edge).not.toContain(`function ${fn}(`);
    });
  });
});
