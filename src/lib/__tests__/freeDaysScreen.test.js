import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { renderToString } from "react-dom/server";
import React from "react";
import { countFreeDays, ambiguousRestLabels } from "../scheduleAnalysis";
import { FreeDaysView } from "../../screens/app/freeDaysView";

// La pantalla de días libres es lo que escribe `restCodes` en el cálculo.
// Estos tests fijan el contrato: renderiza, pregunta solo por lo dudoso,
// y marcar una etiqueta cambia el número de días libres de verdad.

const month = { month: 9, year: 2026 };

const event = (day, extra) => ({
  day,
  month: 9,
  year: 2026,
  type: "duty",
  label: "",
  ...extra,
});

const schedule = {
  1: [event(1, { label: "MAD-LHR", flightNumber: "IB3160", legs: [{ sequence: 1, originIata: "MAD", destinationIata: "LHR" }] })],
  2: [event(2, { type: "rest", label: "L" })],
  3: [event(3, { type: "reserve", label: "IM" })],
  4: [event(4, { type: "training", label: "CR" })],
  5: [event(5, { label: "ASUNTOS PROPIOS" })],
  6: [event(6, { type: "rest", label: "V", desc: "Vacaciones" })],
  7: [event(7, { label: "FESTIVO" })],
};

const events = Object.values(schedule).flat();

const render = (restCodes = []) =>
  renderToString(
    React.createElement(FreeDaysView, {
      schedule,
      schedulePeriod: month,
      timeZone: "Europe/Madrid",
      restCodes: new Set(restCodes),
      onToggleRestCode: async () => {},
      onBack: () => {},
    }),
  );

// El contador sale como <strong>26</strong> <!-- -->días libres: React mete
// un comentario entre el número y el texto, así que se ignoran los comentarios.
const libreCount = (html) =>
  Number(/<strong[^>]*>(\d+)<\/strong>(?:\s|<!--.*?-->)*días libres/i.exec(html)?.[1]);

// La sección de preguntas, para mirar qué etiquetas se están preguntando
// sin confundirlas con las ya marcadas que se listan más abajo.
const preguntas = (html) => {
  const desde = html.indexOf("¿Alguna de estas etiquetas es descanso?");
  const hasta = html.indexOf("Tus etiquetas de descanso");
  return desde < 0 ? "" : html.slice(desde, hasta);
};

describe("pantalla de días libres", () => {
  it("renderiza la rejilla del mes y el resumen", () => {
    const html = render();
    expect(html).toContain("Días libres");
    expect(html).toContain("grid-cols-7");
    // El mes de septiembre de 2026 empieza en martes: 30 celdas de día.
    for (const day of [1, 15, 30]) expect(html).toContain(`>${day}<`);
  });

  it("pregunta solo por las etiquetas dudosas", () => {
    const html = render();
    expect(html).toContain("ASUNTOS PROPIOS");
    expect(html).toContain("FESTIVO");
    // Un vuelo, un descanso, una reserva o un curso ya se sabe qué son.
    expect(ambiguousRestLabels(events, new Set()).map((c) => c.label)).toEqual([
      "ASUNTOS PROPIOS",
      "FESTIVO",
    ]);
  });

  it("cuenta las vacaciones como libres sin preguntar", () => {
    // Días 2 (L), 6 (V) y los libres sin evento salen libres; 1, 3, 4, 5, 7 trabajan.
    expect(countFreeDays({ todos: events }, month, (e) => e.day, new Set())).toBe(30 - 5);
    expect(ambiguousRestLabels(events, new Set()).some((c) => c.label === "V")).toBe(false);
  });

  it("marcar una etiqueta como descanso sube los días libres y deja de preguntarla", () => {
    const antes = render();
    const despues = render(["ASUNTOS PROPIOS"]);

    expect(libreCount(antes)).toBe(25);
    expect(libreCount(despues)).toBe(26);
    // Ya no se pregunta por ella, pero sigue estando en la lista de marcadas.
    expect(preguntas(antes)).toContain("ASUNTOS PROPIOS");
    expect(preguntas(despues)).not.toContain("ASUNTOS PROPIOS");
    expect(preguntas(despues)).toContain("FESTIVO");
    expect(despues).toContain("ASUNTOS PROPIOS");
  });

  it("el resumen y la pantalla cuentan lo mismo", () => {
    // El resumen llama a countFreeDays con las mismas etiquetas: si la pantalla
    // dice 25 con el set vacío, el resumen también debe decir 25.
    const conEtiquetas = countFreeDays({ todos: events }, month, (e) => e.day, new Set(["ASUNTOS PROPIOS"]));
    expect(conEtiquetas).toBe(30 - 4);
  });
});

describe("cableado de la pantalla", () => {
  const leer = (ruta) => readFileSync(new URL(`../../../${ruta}`, import.meta.url), "utf8");

  it("App carga las etiquetas y las pasa al resumen", () => {
    const app = leer("src/App.jsx");
    expect(app).toContain("loadRestCodes");
    expect(app).toContain("restCodes={restCodes}");
    expect(app).toContain('active === "freeDays"');
  });

  it("el resumen usa las etiquetas en countFreeDays", () => {
    const summary = leer("src/screens/app/summaryView.jsx");
    expect(summary).toMatch(/countFreeDays\([\s\S]*restCodes,/);
  });

  it("Ajustes lleva a la pantalla", () => {
    expect(leer("src/screens/app/settingsView.jsx")).toContain("onOpenFreeDays");
  });
});
