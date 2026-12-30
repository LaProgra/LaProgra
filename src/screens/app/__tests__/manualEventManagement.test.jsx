import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "https://app.test/",
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Element = dom.window.Element;
globalThis.Node = dom.window.Node;
globalThis.SVGElement = dom.window.SVGElement;
globalThis.MutationObserver = dom.window.MutationObserver;
globalThis.getComputedStyle = dom.window.getComputedStyle;
globalThis.requestAnimationFrame = (callback) => setTimeout(callback, 0);
globalThis.cancelAnimationFrame = () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { CalendarView } = await import("../calendarView.jsx");
const { getDateInTimeZone, zonedDateTimeToUtc } = await import("../../../lib/timeZone");

const today = getDateInTimeZone("Europe/Madrid");
const event = {
  id: "manual-event-1",
  ownerId: "user-1",
  day: today.day,
  month: today.month,
  year: today.year,
  label: "Dentista",
  desc: "Revisión anual",
  startsAt: zonedDateTimeToUtc(today, "10:00", "Europe/Madrid"),
  endsAt: zonedDateTimeToUtc(today, "11:00", "Europe/Madrid"),
  type: "manual",
  source: "manual",
  visibility: "private",
};

describe("edición y eliminación de eventos manuales", () => {
  let React;
  let act;
  let createRoot;
  let root;
  let container;
  let confirmOriginal;
  const onUpdateManualEvent = vi.fn(async () => {});
  const onDeleteManualEvent = vi.fn(async () => {});

  beforeEach(async () => {
    ({ act } = await import("react"));
    React = await import("react");
    ({ createRoot } = await import("react-dom/client"));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onUpdateManualEvent.mockClear();
    onDeleteManualEvent.mockClear();
    confirmOriginal = window.confirm;
    window.confirm = vi.fn(() => true);
    await act(async () => {
      root.render(
        React.createElement(CalendarView, {
          theme: "light",
          profile: { base: "MAD", displayTimeZone: "base" },
          schedule: {
            events: { [event.day]: [event] },
            period: { month: event.month, year: event.year },
          },
          timeZone: "Europe/Madrid",
          timeZonePreference: "base",
          currentUserId: "user-1",
          onAddManualEvent: async () => {},
          onUpdateManualEvent,
          onDeleteManualEvent,
        }),
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.confirm = confirmOriginal;
  });

  async function openEvent() {
    const slab = [...container.querySelectorAll("button.slab")].find((button) =>
      button.textContent.includes(event.label),
    );
    expect(slab).toBeTruthy();
    await act(async () => {
      slab.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
  }

  it("el mes crece con sus slabs y deja scroll interno si alcanza el límite", async () => {
    const calendar = container.firstElementChild;
    expect(calendar.className).toContain(
      "pb-[calc(64px+env(safe-area-inset-bottom))]",
    );
    const monthPanel = calendar.querySelector("section.mt-4");
    expect(monthPanel.className).toContain("flex-[0_1_auto]");
    expect(monthPanel.className).toContain("lg:flex-1");
    const monthScroller = monthPanel.querySelector(".overflow-y-auto");
    expect(monthScroller.className).toContain("flex-[0_1_auto]");
    expect(monthScroller.className).toContain("lg:flex-1");

    await act(async () => {
      root.render(
        React.createElement(CalendarView, {
          theme: "light",
          profile: { base: "MAD", displayTimeZone: "base" },
          schedule: {
            events: { [event.day]: [event] },
            period: { month: event.month, year: event.year },
          },
          timeZone: "Europe/Madrid",
          timeZonePreference: "base",
          showSlabTimes: true,
          currentUserId: "user-1",
          onAddManualEvent: async () => {},
          onUpdateManualEvent,
          onDeleteManualEvent,
        }),
      );
    });

    expect(container.firstElementChild.className).toContain("pb-24");
    expect(container.firstElementChild.className).toContain("lg:pb-8");
  });

  it("abre el editor con los datos actuales y guarda el mismo evento", async () => {
    await openEvent();
    const editButton = [...container.querySelectorAll("button")].find((button) =>
      button.textContent.includes("Editar"),
    );
    expect(editButton).toBeTruthy();
    await act(async () => {
      editButton.click();
    });

    expect(container.textContent).toContain("Editar evento");
    const titleInput = container.querySelector('input:not([type="date"]):not([type="time"]):not([type="checkbox"]):not([type="radio"])');
    expect(titleInput.value).toBe("Dentista");
    const setInputValue = Object.getOwnPropertyDescriptor(
      dom.window.HTMLInputElement.prototype,
      "value",
    ).set;
    await act(async () => {
      setInputValue.call(titleInput, "Dentista nuevo");
      titleInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });

    const saveButton = [...container.querySelectorAll("button")].find((button) =>
      button.textContent.includes("Guardar cambios"),
    );
    await act(async () => {
      saveButton.click();
    });
    expect(onUpdateManualEvent).toHaveBeenCalledWith(expect.objectContaining({
      id: "manual-event-1",
      label: "Dentista nuevo",
      source: "manual",
      startsAt: event.startsAt,
      endsAt: event.endsAt,
    }));
  });

  it("pide confirmación y elimina el evento seleccionado", async () => {
    await openEvent();
    const deleteButton = [...container.querySelectorAll("button")].find((button) =>
      button.textContent.includes("Eliminar"),
    );
    await act(async () => {
      deleteButton.click();
    });

    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("Dentista"));
    expect(onDeleteManualEvent).toHaveBeenCalledWith(expect.objectContaining({ id: "manual-event-1" }));
  });

  it("no ofrece gestionar el evento manual de una amistad", async () => {
    await act(async () => {
      root.render(
        React.createElement(CalendarView, {
          theme: "light",
          profile: { base: "MAD", displayTimeZone: "base" },
          schedule: { events: {}, period: { month: event.month, year: event.year } },
          timeZone: "Europe/Madrid",
          currentUserId: "user-1",
          friends: [{ id: "friend-1" }],
          matchUsers: [{
            id: "friend-1",
            username: "Amiga",
            events: [{ ...event, id: "friend-manual-event" }],
          }],
          onAddManualEvent: async () => {},
          onUpdateManualEvent,
          onDeleteManualEvent,
        }),
      );
    });
    await openEvent();

    expect(container.textContent).not.toContain("Editar");
    expect(container.textContent).not.toContain("Eliminar");
  });
});
