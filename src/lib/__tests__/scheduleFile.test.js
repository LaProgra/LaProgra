import { describe, expect, it } from "vitest";
import { readScheduleFile } from "../scheduleFile";

// File sintético: el importador solo necesita arrayBuffer().
const fileFrom = (bytes, name = "programacion.csv") => ({
  name,
  arrayBuffer: async () => new Uint8Array(bytes).buffer,
});

// "Finalización" en windows-1252: el "ó" es 0xF3.
const CABECERA_1252 = [
  ...new TextEncoder().encode('"Asunto","Fecha de finalizaci'),
  0xf3,
  ...new TextEncoder().encode('n"'),
];

describe("readScheduleFile", () => {
  it("decodifica un CSV de Outlook en windows-1252 sin romper los acentos", async () => {
    const texto = await readScheduleFile(fileFrom(CABECERA_1252));

    expect(texto).toContain("finalización");
    expect(texto).not.toContain("\uFFFD");
  });

  it("deja intacto un fichero UTF-8 con acentos", async () => {
    const original = '"Asunto"\n"Firma 06:25"\n"DÍA LIBRE"';
    const bytes = new TextEncoder().encode(original);

    const texto = await readScheduleFile(fileFrom(bytes));

    expect(texto).toBe(original);
    expect(texto).toContain("DÍA LIBRE");
  });

  it("no toca un CSV sin acentos", async () => {
    const original = '"Asunto","Comienzo"\n"IB781  MAD0530-BER0835",07:30';
    const texto = await readScheduleFile(fileFrom([...new TextEncoder().encode(original)]));

    expect(texto).toBe(original);
  });

  it("se queda con el texto aunque no pueda decodificar limpio", async () => {
    const texto = await readScheduleFile(fileFrom([0x41, 0x81, 0x42]));
    expect(typeof texto).toBe("string");
  });
});
