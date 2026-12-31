const PUBLIC_START_KEY = "laprograma-pwa-public-start";
let deferredInstallPrompt = null;
const installPromptListeners = new Set();

function notifyInstallPromptListeners() {
  const available = Boolean(deferredInstallPrompt);
  installPromptListeners.forEach((listener) => listener(available));
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    notifyInstallPromptListeners();
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    notifyInstallPromptListeners();
  });
}

export function subscribeToInstallPrompt(listener) {
  installPromptListeners.add(listener);
  listener(Boolean(deferredInstallPrompt));
  return () => installPromptListeners.delete(listener);
}

export function takeInstallPrompt() {
  const prompt = deferredInstallPrompt;
  deferredInstallPrompt = null;
  notifyInstallPromptListeners();
  return prompt;
}

export function isPwaInstalled() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)")?.matches === true ||
    window.navigator.standalone === true
  );
}

export function isValidPublicCalendarPath(path) {
  return typeof path === "string" && /^\/user\/[a-z0-9_-]{3,30}\/?$/i.test(path);
}

export function savePublicPwaStartPath(path) {
  if (!isValidPublicCalendarPath(path)) return;
  try {
    window.localStorage.setItem(PUBLIC_START_KEY, path);
  } catch {
    // La instalación sigue funcionando aunque el almacenamiento esté bloqueado.
  }
}

export function redirectInstalledPublicCalendar() {
  if (
    typeof window === "undefined" ||
    !isPwaInstalled() ||
    window.location.pathname !== "/" ||
    new URLSearchParams(window.location.search).get("pwa") !== "1"
  ) {
    return false;
  }
  try {
    const path = window.localStorage.getItem(PUBLIC_START_KEY);
    if (!isValidPublicCalendarPath(path)) return false;
    window.location.replace(path);
    return true;
  } catch {
    return false;
  }
}
