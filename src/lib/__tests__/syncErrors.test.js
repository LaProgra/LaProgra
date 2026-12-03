import { describe, expect, it } from "vitest";
import { describeSyncError, redactSyncError } from "../syncErrors";

// Los mensajes que se guardan en la base los acaba viendo la usuaria, así que
// tienen que ser legibles y no pueden filtrar el enlace del calendario (que
// lleva su identificador personal).
describe("describeSyncError", () => {
  it("explica un enlace caducado", () => {
    const message = describeSyncError(new Error("No se ha podido descargar el calendario de Swiftair (HTTP 403)."));
    expect(message).toMatch(/ya no es válido/);
    expect(message).toMatch(/Crea uno nuevo/);
  });

  it("distingue un 404", () => {
    expect(describeSyncError(new Error("HTTP 404"))).toMatch(/ya no existe/);
  });

  it("no asusta con una caída del servidor: dice que se reintentará", () => {
    const message = describeSyncError(new Error("HTTP 503"));
    expect(message).toMatch(/no responde bien/);
    expect(message).toMatch(/reintentará/);
  });

  it("explica el caso de un calendario sin actividades recientes", () => {
    const message = describeSyncError(
      new Error("No se han encontrado actividades posteriores al primer día del mes anterior."),
    );
    expect(message).toMatch(/no trae actividades recientes/);
    // Este no es un error técnico y no debería sugerir cambiar el enlace a la ligera.
    expect(message).not.toMatch(/contraseña|PIN/);
  });

  it("reconoce problemas de red", () => {
    expect(describeSyncError(new Error("fetch failed"))).toMatch(/problema de red/);
    expect(describeSyncError(new Error("The operation timed out"))).toMatch(/problema de red/);
  });

  it("reconoce demasiadas redirecciones", () => {
    expect(describeSyncError(new Error("Demasiadas redirecciones al descargar el calendario.")))
      .toMatch(/redirige demasiadas veces/);
  });

  it("siempre devuelve algo útil, incluso con un error raro", () => {
    const message = describeSyncError(new Error("TypeError: x is not a function"));
    expect(message).toMatch(/Reimporta el calendario/);
    expect(message.length).toBeGreaterThan(20);
  });

  it("no revienta con entradas vacías o nulas", () => {
    expect(typeof describeSyncError(null)).toBe("string");
    expect(describeSyncError(undefined)).toMatch(/No se ha podido actualizar/);
    expect(describeSyncError("")).toMatch(/No se ha podido actualizar/);
  });
});

describe("redactSyncError", () => {
  it("quita las URL del texto: el enlace identifica a la persona", () => {
    const texto = redactSyncError(
      "No se pudo descargar https://p01-calendars.icloud.com/published/2/abcdef123456 por un 500",
    );
    expect(texto).not.toContain("icloud.com");
    expect(texto).not.toContain("abcdef123456");
    expect(texto).toContain("[enlace]");
  });

  it("quita también los enlaces webcal", () => {
    expect(redactSyncError("fallo en webcal://p01.icloud.com/xyz")).not.toContain("xyz");
  });

  it("deja intacto un mensaje sin enlaces", () => {
    const mensaje = "El enlace del calendario ya no es válido.";
    expect(redactSyncError(mensaje)).toBe(mensaje);
  });

  it("un mensaje ya traducido no se toca", () => {
    const traducido = describeSyncError(new Error("HTTP 403"));
    expect(redactSyncError(traducido)).toBe(traducido);
  });
});
