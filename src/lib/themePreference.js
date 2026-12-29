const THEME_STORAGE_KEY = "laprograma-theme";

export function readThemePreference() {
  try {
    return globalThis.localStorage?.getItem(THEME_STORAGE_KEY) === "dark"
      ? "dark"
      : "light";
  } catch {
    return "light";
  }
}

export function writeThemePreference(theme) {
  try {
    globalThis.localStorage?.setItem(
      THEME_STORAGE_KEY,
      theme === "dark" ? "dark" : "light",
    );
  } catch {
    // Si el navegador bloquea el almacenamiento, el cambio de tema sigue funcionando.
  }
}
