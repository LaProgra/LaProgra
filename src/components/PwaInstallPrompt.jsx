import { useEffect, useState } from "react";
import { Download, MoreHorizontal, Share, X } from "lucide-react";
import {
  isPwaInstalled,
  savePublicPwaStartPath,
  subscribeToInstallPrompt,
  takeInstallPrompt,
} from "../lib/pwaInstall";

const DISMISS_KEY = "laprograma-pwa-install-dismissed";
const DISMISS_FOR_MS = 7 * 24 * 60 * 60 * 1000;

function isAppleMobile() {
  if (typeof navigator === "undefined") return false;
  return (
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function isMobileDevice() {
  return typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

function wasDismissedRecently() {
  try {
    const dismissedAt = Number(localStorage.getItem(DISMISS_KEY));
    return Number.isFinite(dismissedAt) && Date.now() - dismissedAt < DISMISS_FOR_MS;
  } catch {
    return false;
  }
}

export function PwaInstallPrompt({
  theme = "light",
  publicStartPath = "",
  aboveBottomNav = false,
}) {
  const [canInstall, setCanInstall] = useState(false);
  const [appleMobile, setAppleMobile] = useState(false);
  const [mobileDevice, setMobileDevice] = useState(false);
  const [installed, setInstalled] = useState(true);
  const [dismissed, setDismissed] = useState(true);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const dark = theme === "dark";

  useEffect(() => {
    setAppleMobile(isAppleMobile());
    setMobileDevice(isMobileDevice());
    setInstalled(isPwaInstalled());
    setDismissed(wasDismissedRecently());
    const unsubscribe = subscribeToInstallPrompt(setCanInstall);
    const onInstalled = () => setInstalled(true);
    const displayMode = window.matchMedia?.("(display-mode: standalone)");
    displayMode?.addEventListener?.("change", onInstalled);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      unsubscribe();
      displayMode?.removeEventListener?.("change", onInstalled);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const close = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // El aviso solo volverá en esta sesión si el almacenamiento no está disponible.
    }
  };

  const install = async () => {
    // iOS no ofrece beforeinstallprompt; guarda la ruta al iniciar el flujo
    // para que el icono añadido desde un calendario público vuelva a él.
    savePublicPwaStartPath(publicStartPath);
    if (appleMobile || !canInstall) {
      setInstructionsOpen(true);
      return;
    }
    const promptEvent = takeInstallPrompt();
    if (!promptEvent) {
      setInstructionsOpen(true);
      return;
    }
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice?.outcome === "accepted") {
        savePublicPwaStartPath(publicStartPath);
        setInstalled(true);
      }
    } catch {
      // Si el navegador cierra o rechaza el diálogo, no se interrumpe la app.
    }
  };

  if (installed || dismissed || (!canInstall && !mobileDevice)) return null;

  const position = aboveBottomNav
    ? "bottom-[calc(68px+env(safe-area-inset-bottom))]"
    : "bottom-[max(12px,env(safe-area-inset-bottom))]";

  return (
    <>
      <aside
        aria-label="Instalar LaProgra"
        className={`fixed inset-x-3 ${position} z-[70] mx-auto max-w-md lg:hidden ${
          dark
            ? "border-white/[.1] bg-[#181B20] text-white"
            : "border-black/[.08] bg-white text-slate-900"
        } rounded-2xl border p-3 shadow-xl`}
      >
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#176BFF] text-white">
            <Download size={19} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Instala LaProgra en tu móvil</p>
            <p className={`mt-0.5 text-xs ${dark ? "text-slate-300" : "text-slate-500"}`}>
              Ábrela desde tu pantalla de inicio.
            </p>
          </div>
          <button
            type="button"
            onClick={install}
            className="shrink-0 rounded-xl bg-[#176BFF] px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
          >
            {canInstall && !appleMobile ? "Instalar" : "Cómo"}
          </button>
          <button
            type="button"
            onClick={close}
            aria-label="Ocultar aviso de instalación"
            className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${dark ? "text-slate-300 hover:bg-white/[.08]" : "text-slate-500 hover:bg-black/[.05]"}`}
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>
      </aside>

      {instructionsOpen && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/40 p-3 backdrop-blur-sm sm:items-center">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-install-title"
            className={`w-full max-w-sm rounded-[24px] p-5 shadow-2xl ${dark ? "bg-[#181B20] text-white" : "bg-white text-slate-900"}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="mb-3 grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-300">
                  {appleMobile ? <Share size={19} aria-hidden="true" /> : <MoreHorizontal size={19} aria-hidden="true" />}
                </span>
                <h2 id="pwa-install-title" className="text-lg font-semibold">
                  Añade LaProgra a inicio
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setInstructionsOpen(false)}
                aria-label="Cerrar instrucciones"
                className={`grid h-9 w-9 place-items-center rounded-full ${dark ? "text-slate-300 hover:bg-white/[.08]" : "text-slate-500 hover:bg-black/[.05]"}`}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            {appleMobile ? (
              <ol className={`mt-4 list-decimal space-y-2 pl-5 text-sm ${dark ? "text-slate-200" : "text-slate-600"}`}>
                <li>Toca <strong className={dark ? "text-white" : "text-slate-900"}>Compartir</strong> en Safari.</li>
                <li>Elige <strong className={dark ? "text-white" : "text-slate-900"}>Añadir a pantalla de inicio</strong>.</li>
                <li>Confirma con <strong className={dark ? "text-white" : "text-slate-900"}>Añadir</strong>.</li>
              </ol>
            ) : (
              <ol className={`mt-4 list-decimal space-y-2 pl-5 text-sm ${dark ? "text-slate-200" : "text-slate-600"}`}>
                <li>Abre el menú <strong className={dark ? "text-white" : "text-slate-900"}>⋮</strong> del navegador.</li>
                <li>Toca <strong className={dark ? "text-white" : "text-slate-900"}>Instalar aplicación</strong> o <strong className={dark ? "text-white" : "text-slate-900"}>Añadir a pantalla de inicio</strong>.</li>
                <li>Confirma la instalación.</li>
              </ol>
            )}
          </section>
        </div>
      )}
    </>
  );
}
