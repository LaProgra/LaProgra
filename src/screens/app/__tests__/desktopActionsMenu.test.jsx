import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// En escritorio, el PDF y el uso horario vivían en la columna: una fila de
// botones más el selector. Ahora van en un sub-menú que abre el burger de al
// lado de Horarios, y la columna queda libre.

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "https://app.test/",
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
try {
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
  });
} catch {
  // Solo lectura en algunas versiones de Node.
}
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Element = dom.window.Element;
globalThis.Node = dom.window.Node;
globalThis.SVGElement = dom.window.SVGElement;
globalThis.MutationObserver = dom.window.MutationObserver;
globalThis.ResizeObserver = dom.window.ResizeObserver || class { observe() {} unobserve() {} disconnect() {} };
globalThis.IntersectionObserver = dom.window.IntersectionObserver || class { observe() {} unobserve() {} disconnect() {} };
globalThis.getComputedStyle = dom.window.getComputedStyle;
globalThis.requestAnimationFrame = (callback) => setTimeout(callback, 0);
globalThis.cancelAnimationFrame = () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { AppNav } = await import("../appNav.jsx");

const props = {
  active: "calendar",
  setActive: () => {},
  desktop: true,
  timeZonePreference: "base",
  baseIata: "BCN",
  baseTimeZone: "Europe/Madrid",
  displayTimeZone: "Europe/Madrid",
  onTimeZoneChange: () => {},
  onLogout: () => {},
};

describe("el burger de escritorio esconde PDF y uso horario", () => {
  let act;
  let React;
  let createRoot;
  let contenedor;
  let root;

  beforeEach(async () => {
    ({ act } = await import("react"));
    React = await import("react");
    ({ createRoot } = await import("react-dom/client"));
    contenedor = document.createElement("div");
    document.body.appendChild(contenedor);
    root = createRoot(contenedor);
  });

  afterEach(() => {
    act(() => root.unmount());
    contenedor.remove();
  });

  const burger = () =>
    contenedor.querySelector('[aria-label="Más acciones del calendario"]');
  const subMenu = () =>
    contenedor.querySelector('[aria-label="Más acciones del calendario"][role]') ||
    contenedor.querySelector("section[aria-label='Más acciones del calendario']");

  async function montar(extra = {}) {
    await act(async () => {
      root.render(React.createElement(AppNav, { ...props, ...extra }));
    });
  }

  async function abrir() {
    await act(async () => {
      burger().dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
  }

  it("el burger está en la misma fila que Horarios", async () => {
    await montar();
    const botonHorarios = [...contenedor.querySelectorAll("button")].find(
      (b) => b.textContent.includes("Horarios"),
    );
    expect(botonHorarios).toBeTruthy();
    expect(burger()).toBeTruthy();
    // Mismo contenedor de fila: ni uno envuelto en otro div.
    expect(burger().parentElement).toBe(botonHorarios.parentElement);
  });

  it("LaPrograMark en desktop navega al calendario sin desplegar menú", async () => {
    const setActive = vi.fn();
    await montar({ active: "summary", setActive });
    const logo = contenedor.querySelector('[aria-label="Ir al calendario"]');
    expect(logo).toBeTruthy();

    await act(async () => {
      logo.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });

    expect(setActive).toHaveBeenCalledWith("calendar");
    expect(document.body.querySelector('[role="menu"]')).toBeFalsy();
  });

  it("cerrado, PDF y selector no están en la columna", async () => {
    await montar();
    const aside = contenedor.querySelector("aside");
    expect(aside.textContent).not.toContain("PDF");
    expect(aside.querySelector("select#time-zone-mode")).toBeFalsy();
    expect(subMenu()).toBeFalsy();
  });

  it("abierto, salen PDF y el selector", async () => {
    await montar();
    await abrir();
    expect(subMenu(), "el sub-menú debe abrirse").toBeTruthy();
    expect(subMenu().textContent).toContain("Descargar PDF");
    expect(subMenu().querySelector("select#time-zone-mode")).toBeTruthy();
    expect(burger().getAttribute("aria-expanded")).toBe("true");
  });

  it("el PDF del sub-menú lanza la descarga", async () => {
    const escucha = vi.fn();
    window.addEventListener("calendar:download", escucha);
    await montar();
    await abrir();
    const boton = [...subMenu().querySelectorAll("button")].find((b) =>
      b.textContent.includes("Descargar PDF"),
    );
    await act(async () => {
      boton.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    expect(escucha).toHaveBeenCalled();
    // Y se cierra, que es lo que se espera tras elegir una acción.
    expect(subMenu()).toBeFalsy();
    window.removeEventListener("calendar:download", escucha);
  });

  it("Cerrar sesión queda dentro de Más y cierra el sub-menú", async () => {
    const onLogout = vi.fn();
    await montar({ onLogout });
    await abrir();
    const boton = [...subMenu().querySelectorAll("button")].find((item) =>
      item.textContent.includes("Cerrar sesión"),
    );
    expect(boton).toBeTruthy();

    await act(async () => {
      boton.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });

    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(subMenu()).toBeFalsy();
  });

  it("se cierra con el fondo y con el propio burger", async () => {
    await montar();
    await abrir();
    const fondo = contenedor.querySelector('[aria-label="Cerrar más acciones"]');
    expect(fondo).toBeTruthy();
    await act(async () => {
      fondo.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    expect(subMenu()).toBeFalsy();

    await abrir();
    expect(subMenu()).toBeTruthy();
    await abrir();
    expect(subMenu()).toBeFalsy();
  });

  it("el sub-menú se ancla a la fila de botones, no al fondo de la columna", async () => {
    // Si se anclara al bloque inferior, al abrirse taparía el aviso de zona.
    await montar({ showTimeZoneNotice: false });
    await abrir();
    const seccion = contenedor.querySelector(
      "section[aria-label='Más acciones del calendario']",
    );
    expect(seccion.parentElement).toBe(burger().parentElement);
    expect(seccion.className).toContain("bottom-full");
  });

  it("con el sub-menú abierto, el aviso de zona se aparta", async () => {
    // El panel flotante se abre justo encima del aviso; si siguiera visible,
    // quedaría debajo del panel y parecería un fallo de pintado.
    await montar();
    await act(async () => {
      window.dispatchEvent(
        new dom.window.CustomEvent("calendar:times-visible", { detail: true }),
      );
    });
    const avisoAntes = contenedor.querySelector('[role="status"]');
    expect(avisoAntes, "el aviso debe verse con el menú cerrado").toBeTruthy();
    const horarios = [...contenedor.querySelectorAll("button")].find((button) =>
      button.textContent.includes("Horarios"),
    );
    expect(horarios.getAttribute("aria-pressed")).toBe("true");
    expect(horarios.className).toContain("bg-[#176BFF]");

    await abrir();
    expect(contenedor.querySelector('[role="status"]')).toBeFalsy();

    // Y vuelve al cerrar.
    await abrir();
    expect(contenedor.querySelector('[role="status"]')).toBeTruthy();
  });

  it("fuera del calendario no hay Crear ni fila de acciones", async () => {
    // Amigos ya no es una pantalla aparte con su propia fila de acciones: es
    // un panel modal. En Resumen o en Ajustes no toca ni una cosa ni la otra.
    await montar({ active: "summary" });
    const botones = [...contenedor.querySelectorAll("button")];
    expect(botones.some((b) => b.textContent.includes("Crear"))).toBeFalsy();
    expect(burger()).toBeFalsy();
  });

  it("en compacto, el logo abre acciones y el burger abre el menú de usuario", async () => {
    await montar({ desktop: false });

    const logo = contenedor.querySelector('[aria-label="Acciones del calendario"]');
    expect(logo).toBeTruthy();
    await act(async () => {
      logo.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    expect(contenedor.querySelector('section[aria-label="Acciones y uso horario"]')).toBeTruthy();
    expect(logo.getAttribute("aria-expanded")).toBe("true");

    await act(async () => {
      contenedor
        .querySelector('[aria-label="Cerrar acciones"]')
        .dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    const burger = contenedor.querySelector('[aria-label="Abrir menú de usuario"]');
    expect(burger).toBeTruthy();
    await act(async () => {
      burger.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    expect(document.body.querySelector('[role="menu"][aria-label="Menú de usuario"]')).toBeTruthy();
    expect(contenedor.querySelector('section[aria-label="Acciones y uso horario"]')).toBeFalsy();
  });

  it("el menú de acciones centrado no incluye Calendario", async () => {
    await montar({ desktop: false });
    await act(async () => {
      contenedor
        .querySelector('[aria-label="Acciones del calendario"]')
        .dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });

    const menu = contenedor.querySelector(
      'section[aria-label="Acciones y uso horario"]',
    );
    expect(menu).toBeTruthy();
    expect(menu.className).toContain("left-1/2");
    expect(menu.className).toContain("top-1/2");
    expect(menu.textContent).toContain("Crear");
    expect(menu.textContent).toContain("PDF");
    expect(menu.textContent).not.toContain("Calendario");
  });

  it("desde otra pantalla el logo vuelve al calendario sin abrir acciones", async () => {
    const setActive = vi.fn();
    await montar({ desktop: false, active: "summary", setActive });
    const logo = contenedor.querySelector('[aria-label="Ir al calendario"]');
    expect(logo).toBeTruthy();

    await act(async () => {
      logo.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });

    expect(setActive).toHaveBeenCalledWith("calendar");
    expect(
      contenedor.querySelector('section[aria-label="Acciones y uso horario"]'),
    ).toBeFalsy();
  });

  it("cierra las acciones si la pantalla deja de ser Calendario", async () => {
    await montar({ desktop: false });
    await act(async () => {
      contenedor
        .querySelector('[aria-label="Acciones del calendario"]')
        .dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    expect(
      contenedor.querySelector('section[aria-label="Acciones y uso horario"]'),
    ).toBeTruthy();

    await montar({ desktop: false, active: "summary" });
    expect(
      contenedor.querySelector('section[aria-label="Acciones y uso horario"]'),
    ).toBeFalsy();
  });

  it("el menú compacto bloquea el scroll y se cierra con Escape", async () => {
    await montar({ desktop: false });
    await act(async () => {
      contenedor
        .querySelector('[aria-label="Acciones del calendario"]')
        .dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    expect(document.body.style.overflow).toBe("hidden");

    await act(async () => {
      document.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });

    expect(
      contenedor.querySelector('section[aria-label="Acciones y uso horario"]'),
    ).toBeFalsy();
    expect(document.body.style.overflow).toBe("");
  });

  it("en compacto, Amigos vive en el menú de usuario y no en la barra", async () => {
    const onOpenFriends = vi.fn();
    await montar({ desktop: false, onOpenFriends });

    const nav = contenedor.querySelector("nav");
    expect(nav.textContent).not.toContain("Coincidencias");
    expect(nav.textContent).not.toContain("Amigos");

    await act(async () => {
      contenedor
        .querySelector('[aria-label="Abrir menú de usuario"]')
        .dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    const menu = document.body.querySelector('[role="menu"][aria-label="Menú de usuario"]');
    const amigos = [...menu.querySelectorAll('[role="menuitem"]')].find((item) =>
      item.textContent.includes("Amigos"),
    );
    expect(amigos).toBeTruthy();
    expect(menu.textContent).toContain("Resumen");
    expect(menu.textContent).toContain("Ajustes");
    expect(menu.textContent).toContain("Cerrar sesión");

    await act(async () => {
      amigos.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    expect(onOpenFriends).toHaveBeenCalledTimes(1);
  });

  it("el elemento Cerrar sesión del menú compacto ejecuta el callback", async () => {
    const onLogout = vi.fn();
    await montar({ desktop: false, onLogout });

    await act(async () => {
      contenedor
        .querySelector('[aria-label="Abrir menú de usuario"]')
        .dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    const cerrar = [...document.body.querySelectorAll('[role="menuitem"]')].find((item) =>
      item.textContent.includes("Cerrar sesión"),
    );
    expect(cerrar).toBeTruthy();

    await act(async () => {
      cerrar.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    expect(onLogout).toHaveBeenCalledTimes(1);
  });
});
