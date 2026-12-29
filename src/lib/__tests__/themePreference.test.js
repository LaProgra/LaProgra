import { afterEach, describe, expect, it, vi } from "vitest";
import { readThemePreference, writeThemePreference } from "../themePreference";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("preferencia del modo de color", () => {
  it("recupera el modo oscuro guardado y usa claro ante valores desconocidos", () => {
    const getItem = vi.fn(() => "dark");
    vi.stubGlobal("localStorage", { getItem });
    expect(readThemePreference()).toBe("dark");
    expect(getItem).toHaveBeenCalledWith("laprograma-theme");

    getItem.mockReturnValue("unexpected");
    expect(readThemePreference()).toBe("light");
  });

  it("recuerda el modo elegido", () => {
    const setItem = vi.fn();
    vi.stubGlobal("localStorage", { setItem });
    writeThemePreference("dark");
    expect(setItem).toHaveBeenCalledWith("laprograma-theme", "dark");

    writeThemePreference("light");
    expect(setItem).toHaveBeenLastCalledWith("laprograma-theme", "light");
  });

  it("mantiene la app operativa si el almacenamiento está bloqueado", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => { throw new Error("bloqueado"); },
      setItem: () => { throw new Error("bloqueado"); },
    });

    expect(readThemePreference()).toBe("light");
    expect(() => writeThemePreference("dark")).not.toThrow();
  });
});
