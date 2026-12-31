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
