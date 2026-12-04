import { describe, expect, it, vi } from "vitest";
import { splitDayColumns } from "../vuelingColumns";

// Estos tests usan un calendario inventado con la misma forma que el de
// verdad: columnas por día, actividades apiladas y el avión partido en dos
// renglones. Nada de aquí viene de un PDF real.

const token = (text, x, y) => ({ text, x, y });

// Una columna de verdad, de arriba abajo: día de la semana y actividades.
const columnaDia = (diaSemana, actividades, { pie } = {}) => {
  const tokens = [];
  let y = 460;
  tokens.push(token(diaSemana, 50, y));
  y -= 13;
  for (const actividad of actividades) {
    for (const [texto, dx] of actividad) {
      tokens.push(token(texto, 50 + (dx ?? 0), y));
      y -= 7.2;
    }
  }
  // El pie (Block/Duty) está muy abajo: en el PDF real hay 180 puntos entre el
  // último vuelo y esas horas, no los 7 de una línea de actividad.
  for (const texto of pie ?? []) {
    y -= 25;
    tokens.push(token(texto, 50, y));
  }
  return tokens;
};

describe("lectura de una columna del calendario", () => {
  it("separa los vuelos de un día y les pega el avión partido", () => {
    const tokens = columnaDia("Tue", [
      [["7100"], ["12:40"], ["A13:24"], ["BCN"], ["BRU"], ["E15:26"], ["(32A"], ["PS)"]],
      [["7101"], ["S16:20"], ["BRU"], ["BCN"], ["E18:23"], ["(32A"], ["PS)"]],
    ]);

    const actividades = splitDayColumns(tokens);

    expect(actividades).toHaveLength(2);
    expect(actividades[0].tokens).toEqual(["7100", "12:40", "A13:24", "BCN", "BRU", "E15:26", "(32APS)"]);
    expect(actividades[1].tokens).toEqual(["7101", "S16:20", "BRU", "BCN", "E18:23", "(32APS)"]);
  });

  it("no se traga el día de la semana dentro de la primera actividad", () => {
    // Antes, «Tue SROF» acababa siendo un código «Tue» y SROF se perdía.
    const actividades = splitDayColumns(columnaDia("Mon", [[["SROF"]]]));

    expect(actividades).toHaveLength(1);
    expect(actividades[0].tokens).toEqual(["SROF"]);
  });

  it("un código de cuatro letras no se confunde con un aeropuerto", () => {
    // «RVAC» encaja en el patrón de IATA (tres letras) si no se mira la lista.
    for (const codigo of ["RVAC", "VPER", "SROF", "PAT"]) {
      expect(splitDayColumns(columnaDia("Wed", [[[codigo]]]))[0].tokens).toEqual([codigo]);
    }
  });

  it("los totales del pie no se pegan al último vuelo", () => {
    // «Block» y «Duty» están fuera de la columna; sus horas, dentro.
    const tokens = columnaDia(
      "Thu",
      [[["7100"], ["S13:24"], ["BCN"], ["BRU"], ["E15:26"], ["(32A"], ["PS)"]],
       [["7101"], ["S16:20"], ["BRU"], ["BCN"], ["E18:23"], ["(32A"], ["PS)"]],
       [["7204"], ["S19:35"], ["BCN"], ["ALG"], ["E20:48"], ["(32A"], ["PS)"]],
       [["7205"], ["S21:50"], ["ALG"], ["BCN"], ["E23:13"], ["(32A"], ["PS)"]],
      ],
      { pie: ["06:50", "10:50"] },
    );

    const actividades = splitDayColumns(tokens);
    const ultimo = actividades.at(-1);

    // El último vuelo queda entero y sin horas de más.
    expect(ultimo.tokens).toEqual(["7205", "S21:50", "ALG", "BCN", "E23:13", "(32APS)"]);
    expect(actividades).toHaveLength(4);
  });

  it("una columna vacía no inventa actividades", () => {
    expect(splitDayColumns([])).toEqual([]);
    expect(splitDayColumns([token("Fri", 50, 460)])).toEqual([]);
  });
});
