import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import * as pdfjsNode from "pdfjs-dist/legacy/build/pdf.mjs";

// De punta a punta: un PDF de verdad → `extractCrewSchedule` → eventos.
//
// El PDF es sintético (ver generarFixtureVueling.mjs): tiene la forma del
// calendario real, pero ni un dato de nadie. Sigue este camino porque
// `extractCrewSchedule` es justo lo que llama la app al importar, y es donde
// estaban los fallos (canvas, prefijos de hora, avión partido, totales al pie).
//
// La única pieza sustituida es pdf.js: el build de navegador necesita un
// worker web, que en Node no existe. Se usa el build de node del mismo
// paquete, con la misma API.
// src/importers/__tests__ → raíz del repo son tres niveles.
const WORKER = new URL(
  "../../../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
  import.meta.url,
).pathname;

// El importador importa el build de navegador y le fija `workerSrc` a una ruta
// que vite no sirve desde Node. El build de node trae su propio worker al lado,
// así que la ruta se fija aquí, al abrir el documento, que es cuando se usa.
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: pdfjsNode.GlobalWorkerOptions,
  getDocument(options) {
    pdfjsNode.GlobalWorkerOptions.workerSrc = WORKER;
    return pdfjsNode.getDocument(options);
  },
}));

const { extractCrewSchedule } = await import("../vuelingScheduleImporter");

const pdf = readFileSync(new URL("./fixtures/vueling-calendario.pdf", import.meta.url));
const file = {
  name: "vueling-calendario.pdf",
  arrayBuffer: async () => pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength),
};

describe("importar un PDF de Vueling de punta a punta", () => {
  it("lee el periodo", async () => {
    const { period } = await extractCrewSchedule(file);
    expect(period).toEqual({ month: 4, year: 2027 });
  });

  it("no pierde vuelos y les pone hora de fin", async () => {
    const { events } = await extractCrewSchedule(file);
    const vuelos = Object.values(events).flat().filter((e) => /^[A-Z]{3}-[A-Z]{3}$/.test(e.label));

    // 4 el día 2 y 2 el día 3, todos con llegada `E` o `S`.
    expect(vuelos).toHaveLength(6);
    expect(vuelos.every((v) => v.startsAt && v.endsAt)).toBe(true);
    expect(vuelos.every((v) => v.legs.length === 1)).toBe(true);
    expect(vuelos.map((v) => v.flightNumber).sort()).toEqual([
      "7100", "7101", "7204", "7205", "7300", "7301",
    ]);
  });

  it("convierte la hora local del PDF a un instante con fecha", async () => {
    const { events } = await extractCrewSchedule(file);
    const primerVuelo = events[2].find((e) => e.flightNumber === "7100");

    expect(primerVuelo.startsAt).toBe("2027-04-02T13:24:00.000Z");
    expect(primerVuelo.endsAt).toBe("2027-04-02T15:26:00.000Z");
    // La firma es del mismo día y antes de la salida.
    expect(primerVuelo.firmaAt).toBe("2027-04-02T12:40:00.000Z");
    expect(primerVuelo.label).toBe("BCN-BRU");
  });

  it("un vuelo que aterriza al día siguiente no se queda en el día anterior", async () => {
    const { events } = await extractCrewSchedule(file);
    const ultimo = events[2].find((e) => e.flightNumber === "7205");

    // 21:50 → 23:13, misma fecha.
    expect(ultimo.startsAt).toBe("2027-04-02T21:50:00.000Z");
    expect(ultimo.endsAt).toBe("2027-04-02T23:13:00.000Z");
  });

  it("describe el vuelo con las ciudades de los aeropuertos", async () => {
    const { events } = await extractCrewSchedule(file);
    const primerVuelo = events[2].find((e) => e.flightNumber === "7100");

    expect(primerVuelo.desc).toBe("Barcelona - Brussels");
    // El avión del PDF («(32APS)») no se guarda en ningún sitio: el esquema no
    // tiene columna para él. Lo que importa es que no ensucie la descripción.
    expect(primerVuelo.desc).not.toContain("32A");
  });

  it("los códigos que no son vuelo quedan como descanso", async () => {
    const { events } = await extractCrewSchedule(file);

    for (const [dia, codigo] of [[1, "SROF"], [4, "RVAC"], [5, "VPER"], [6, "PAT"]]) {
      const evento = events[dia][0];
      expect(evento.type).toBe("rest");
      expect(evento.label).toBe(codigo);
    }
  });

  it("no inventa horas ni actividades de los totales del pie", async () => {
    const { events } = await extractCrewSchedule(file);

    for (const [dia, eventos] of Object.entries(events)) {
      for (const evento of eventos) {
        // «Block 06:50» y «Duty 10:50» están fuera de las columnas de día.
        expect(evento.label).not.toMatch(/^0[0-9]:/);
        expect(evento.flightNumber).not.toMatch(/^\d{2}:\d{2}$/);
      }
      expect(eventos.length).toBeLessThan(5);
    }
  });
});
