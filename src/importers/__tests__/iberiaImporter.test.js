import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { importIberiaSchedule } from "../iberiaScheduleImporter";
import { readScheduleFile } from "../../lib/scheduleFile";

// El fixture imita el CSV que exporta Outlook desde ibNet: mismas columnas,
// windows-1252 y CRLF, pero con datos inventados. La estructura de los casos
// límite (día libre a caballo de dos días, firmas sueltas, alumno) está copiada
// del fichero real; los nombres y números no.
const fixtureBytes = readFileSync(
  fileURLToPath(new URL("./fixtures/iberia-programacion.csv", import.meta.url)),
);

const parsearCon = async (encoding) => {
  const texto = new TextDecoder(encoding).decode(fixtureBytes);
  return importIberiaSchedule(texto);
};

const todos = (parsed) => Object.values(parsed.events).flat();
const vuelos = (parsed) => todos(parsed).filter((event) => event.legs.length > 0);

describe("importIberiaSchedule con el CSV de Outlook", () => {
  it("lee el periodo y no pierde ninguna fila con contenido", async () => {
    const parsed = await parsearCon("windows-1252");

    expect(parsed.period).toEqual({ month: 9, year: 2026 });
    // 10 filas de datos -> 10 eventos: las 2 firmas no son un evento aparte
    // (se funden con el vuelo siguiente como firmaAt) y los 2 días libres
    // generan 2 filas cada uno.
    expect(todos(parsed)).toHaveLength(10);
  });

  it("publica una pierna por vuelo con su ruta y horas", async () => {
    const parsed = await parsearCon("windows-1252");
    const lista = vuelos(parsed);

    expect(lista).toHaveLength(4);
    expect(lista[0].legs[0]).toMatchObject({
      sequence: 1,
      flightNumber: "IB781",
      originIata: "MAD",
      destinationIata: "BER",
    });
    // Septiembre en Madrid es UTC+2: 07:30 local -> 05:30Z.
    expect(lista[0].startsAt).toBe("2026-09-04T05:30:00.000Z");
    expect(lista[0].endsAt).toBe("2026-09-04T08:35:00.000Z");
  });

  it("parte el día libre en sus dos días", async () => {
    const parsed = await parsearCon("windows-1252");
    const libres = todos(parsed).filter((event) => event.label === "X");

    // 12-13 y 23-24 de septiembre: cuatro días en total.
    expect(libres.map((event) => event.day).sort((a, b) => a - b)).toEqual([12, 13, 23, 24]);
    libres.forEach((event) => expect(event.type).toBe("rest"));
  });

  it("asigna la firma al primer vuelo del día siguiente", async () => {
    const parsed = await parsearCon("windows-1252");
    const primerVuelo = todos(parsed).find((event) => event.flightNumber === "IB781");

    // Firma 06:25 en Madrid -> 04:25Z.
    expect(primerVuelo.firmaAt).toBe("2026-09-04T04:25:00.000Z");
  });

  it("usa la columna Comienzo para el instante, no la hora del asunto", async () => {
    const parsed = await parsearCon("windows-1252");
    const vuelo = todos(parsed).find((event) => event.flightNumber === "IB785");

    // El asunto dice MAD1350 (13:50) pero la columna Comienzo dice 15:50.
    // El importador usa la columna, que es la fuente de verdad del periodo.
    expect(vuelo.startsAt).toBe("2026-09-25T13:50:00.000Z");
  });

  it("clasifica al alumno como formación y la vacación como descanso", async () => {
    const parsed = await parsearCon("windows-1252");
    const alumno = todos(parsed).find((event) => event.label === "S5");
    const vacacion = todos(parsed).find((event) => event.label === "VA");

    expect(alumno.type).toBe("training");
    expect(vacacion.type).toBe("rest");
    expect(vacacion.isAllDay).toBe(true);
    expect(vacacion.startsAt).toBeNull();
  });

  it("conserva las horas cuando el CSV marca todo el día pero da un horario parcial", () => {
    const parsed = importIberiaSchedule(
      [
        '"Asunto","Fecha de comienzo","Comienzo","Fecha de finalización","Finalización","Todo el día"',
        '"IM - IMAGINARIA","30/12/2026","09:30","30/12/2026","23:59","Verdadero"',
      ].join("\r\n"),
    );
    const imaginaria = todos(parsed)[0];

    expect(imaginaria).toMatchObject({
      label: "IM",
      type: "duty",
      isAllDay: false,
      startsAt: "2026-12-30T08:30:00.000Z",
      endsAt: "2026-12-30T22:59:00.000Z",
    });
  });

  it("decodificado como UTF-8 sí se rompen los acentos", async () => {
    // Esto es lo que pasaba antes del arreglo: File.text() siempre usa UTF-8.
    const texto = new TextDecoder("utf-8").decode(fixtureBytes);
    expect(texto).toContain("\uFFFD");
  });

  it("readScheduleFile detecta windows-1252 y evita el U+FFFD", async () => {
    const texto = await readScheduleFile({
      arrayBuffer: async () => fixtureBytes.buffer.slice(
        fixtureBytes.byteOffset,
        fixtureBytes.byteOffset + fixtureBytes.byteLength,
      ),
    });

    expect(texto).not.toContain("\uFFFD");
    expect(texto).toContain("finalización");
    expect(importIberiaSchedule(texto).period).toEqual({ month: 9, year: 2026 });
  });
});
