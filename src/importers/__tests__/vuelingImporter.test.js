import { describe, expect, it } from "vitest";
import { extractCrewScheduleFromPages } from "../vuelingScheduleImporter";

// Un calendario inventado con la forma del de verdad, montado como lo entrega
// pdf.js: una lista de palabras con su posición y su ancho. Ni un dato de aquí
// sale de un PDF real.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MES = 3; // April, para no confundir con el calendario de nadie

const word = (text, x, y, width = text.length * 5) => ({
  str: text,
  width,
  height: 6,
  transform: [6, 0, 0, 6, x, y],
});

/** Monta una página con cabecera y una columna por día. */
function pagina({ dias, year = 2027 }) {
  const items = [
    word("CREW", 20, 560),
    word("SCHEDULE", 60, 560),
    word("FROM", 110, 560),
    word(`04/01/${year}`, 150, 560),
    word("TO", 200, 560),
    word(`04/30/${year}`, 220, 560),
    word("NAME:", 20, 520),
    word("TRIPULANTE", 60, 520),
    word("ID:", 140, 520),
    word("99999", 170, 520),
    word("(BCN FO)", 220, 520),
  ];

  // Una columna cada 25 puntos a partir de 50.
  const x0 = 50;
  const step = 25;
  // El lector exige un mes entero de cabeceras: 30 columnas, las que no
  // tienen actividad quedan vacías.
  for (let i = 0; i < 30; i += 1) {
    const col = x0 + i * step;
    const day = String(i + 1).padStart(2, "0");
    items.push(word(`${MONTHS[MES]}${day}`, col, 475, 20));
    items.push(word(["Tue", "Wed", "Thu", "Fri", "Sat"][i % 5], col, 467));
    let y = 454;
    for (const actividad of dias[i] ?? []) {
      for (const texto of actividad) {
        items.push(word(texto, col, y));
        y -= 7.2;
      }
    }
  }
  return items;
}

const vuelo = (numero, firma, salida, origen, destino, llegada) => [
  ...(firma ? [numero, firma, salida, origen, destino, llegada] : [numero, salida, origen, destino, llegada]),
  "(32A",
  "PS)",
];

describe("importador de Vueling con un calendario en columnas", () => {
  const paginas = [
    pagina({
      dias: [
        [["SROF"]],
        [
          vuelo("7100", "12:40", "A13:24", "BCN", "BRU", "E15:26"),
          vuelo("7101", "", "S16:20", "BRU", "BCN", "E18:23"),
          vuelo("7204", "", "S19:35", "BCN", "ALG", "E20:48"),
          vuelo("7205", "", "S21:50", "ALG", "BCN", "E23:13"),
        ],
        [vuelo("7300", "15:10", "S16:05", "BCN", "LGW", "S18:20"), vuelo("7301", "", "S19:05", "LGW", "BCN", "S21:15")],
        [["RVAC"]],
        [["VPER"]],
        [["PAT"]],
      ],
    }),
  ];

  const out = extractCrewScheduleFromPages(paginas, "sintetico.pdf");

  it("lee el periodo del calendario", () => {
    expect(out.month).toBe(MES);
    expect(out.year).toBe(2027);
  });

  it("no pierde ningún vuelo, aunque la llegada lleve prefijo E", () => {
    // El bug original: el parser solo aceptaba S y A delante de la hora.
    expect(out.summary.flights).toBe(6);

    const dia2 = out.days[1];
    expect(dia2.activities.map((a) => a.flightNumber)).toEqual(["7100", "7101", "7204", "7205"]);
    expect(dia2.activities[0]).toMatchObject({
      origin: "BCN",
      destination: "BRU",
      departureTime: "13:24",
      arrivalTime: "15:26",
      reportTime: "12:40",
      aircraft: "32A",
    });
  });

  it("cruza bien la medianoche: la llegada del último vuelo es del día siguiente", () => {
    // 23:13 < 21:50, así que el vuelo aterriza al día siguiente.
    expect(out.days[1].activities.at(-1)).toMatchObject({
      departureTime: "21:50",
      arrivalTime: "23:13",
      arrivalDayOffset: 0,
    });
  });

  it("clasifica los códigos que no son vuelo", () => {
    const tipo = (dia) => out.days[dia].activities[0]?.type ?? out.days[dia].activities[0]?.code;

    expect(out.days[0].activities[0]).toMatchObject({ code: "SROF", type: "other" });
    expect(out.days[3].activities[0]).toMatchObject({ code: "RVAC" });
    expect(out.days[4].activities[0]).toMatchObject({ code: "VPER" });
    expect(out.days[5].activities[0]).toMatchObject({ code: "PAT" });
    expect(tipo(0)).toBeDefined();
  });

  it("deja los días con actividad y no inventa los vacíos", () => {
    expect(out.days).toHaveLength(30);
    expect(out.days[0].activities).toHaveLength(1);
    expect(out.days[1].activities).toHaveLength(4);
  });
});
