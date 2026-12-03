import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// El 6 es una función cuyo valor está en que el cron la use. Esta comprobación
// es deliberadamente frágil (mira texto) porque lo que se vigila es un cable:
// que el cron anote el fallo y que lo limpie cuando va bien. Un cambio de
// comportamiento real lo detectan los tests de SQL y de syncErrors.
const raiz = new URL("../../../", import.meta.url);
const edge = readFileSync(new URL("supabase/functions/swiftair-sync/index.ts", raiz), "utf8");

describe("cableado del aviso en el cron", () => {
  it("el cron anota el fallo cuando una fuente falla", () => {
    const bloque = edge.slice(edge.indexOf("async function runCronSync"));
    expect(bloque).toContain("await recordFailure(source.user_id, syncError)");
  });

  it("el cron limpia el aviso cuando la sincronización va bien", () => {
    const bloque = edge.slice(edge.indexOf("async function runCronSync"));
    expect(bloque).toContain("await clearFailure(source.user_id)");
  });

  it("el mensaje se traduce y se redacta antes de guardarse", () => {
    const bloque = edge.slice(edge.indexOf("async function recordFailure"), edge.indexOf("async function runCronSync"));
    expect(bloque).toContain("describeSyncError(syncError)");
    expect(bloque).toContain("redactSyncError(");
  });

  it("se llama a las funciones de la base por su nombre", () => {
    expect(edge).toContain('rpc("record_swiftair_sync_failure"');
    expect(edge).toContain('rpc("clear_swiftair_sync_failure"');
  });

  it("el cliente limpia el aviso al reimportar con éxito", () => {
    const app = readFileSync(new URL("src/App.jsx", raiz), "utf8");
    const bloque = app.slice(app.indexOf("const syncSchedule"));
    expect(bloque).toContain("clearSyncFailure(");
  });
});
