// Lectura de un calendario de tripulación en columnas.
//
// El PDF de Vueling es una tabla: una columna por día y, dentro de cada una,
// las actividades del día apiladas de arriba abajo. Cada actividad es un
// bloque de renglones:
//
//     7100          número de vuelo
//     12:40         hora de firma (solo la primera del día)
//     A13:24        salida (con prefijo: A actual, S scheduled, E estimated…)
//     BCN
//     BRU           destino
//     E15:26        llegada
//     (32A          avión, partido en dos renglones
//     PS)           por el ancho de la columna
//
//   · Los vuelos empiezan por el número de vuelo.
//   · El resto de actividades empiezan por su código (SROF, RVAC, VPER, PAT…).
//
// El importador antiguo solo sabía leer recuadros dibujados. Este PDF no
// dibuja cajas, así que todas las actividades de un día acababan mezcladas en
// un único bloque y el parser de vuelos rechazaba cualquier llegada con un
// prefijo distinto de S o A. Se perdían vuelos enteros sin avisar.
//
// Aquí no se mira el dibujo: se agrupan las palabras por altura y se corta
// cuando aparece el principio de otra actividad.

const FLIGHT_NUMBER = /^\d{3,4}$/;
const CLOCK = /^[A-Z]?\d{2}:\d{2}$/;

// Códigos de actividad que no son vuelo. Se listan solo los que se han visto
// en un calendario real; el que no esté en la lista no corta la actividad, y
// si no encaja en ninguna otra regla acabará en el parser de códigos, que lo
// clasifica como trabajo (lo conservador).
const ACTIVITY_CODES = new Set([
  'SROF', 'AOFF', 'OFF', 'XSOF', 'NROF', 'ZPER',
  'RVAC', 'VAC', 'VPER', 'PAT', 'FR',
  'SBY', 'RES', 'RVA', 'IMAG',
  'LM', 'TRN', 'SIM', 'LPC', 'OPC', 'REU', 'EVAL', 'SBT', 'TAXI',
]);

// Dos palabras de la misma línea del PDF no siempre comparten altura exacta.
const SAME_LINE = 2.5;

const isActivityCode = (text) => ACTIVITY_CODES.has(String(text).toUpperCase());

/**
 * ¿Estas palabras abren una actividad distinta de la anterior?
 *
 * Se es deliberadamente estricto: un falso positivo parte una actividad en
 * dos y se pierde su hora de llegada; uno negativo la alarga y rompe la
 * siguiente. Por eso aquí solo cuentan el número de vuelo y los códigos
 * conocidos. Las horas, los aeropuertos y el avión nunca abren nada.
 */
function startsActivity(texts) {
  const first = texts[0];
  if (!first) return false;
  if (FLIGHT_NUMBER.test(first)) return true;
  return isActivityCode(first);
}

/** Agrupa las palabras de una columna en renglones, de arriba abajo. */
function groupRows(tokens) {
  const rows = [];
  for (const token of [...tokens].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const last = rows.at(-1);
    if (last && Math.abs(last.y - token.y) <= SAME_LINE) last.tokens.push(token);
    else rows.push({ y: token.y, tokens: [token] });
  }
  return rows.map((row) => ({
    y: row.y,
    texts: row.tokens.sort((a, b) => a.x - b.x).map((token) => token.text),
  }));
}

/**
 * Renglones definitivos de un trozo de columna.
 *
 * El avión llega partido («(32A» / «PS)») porque no cabe en el ancho de la
 * columna. Se vuelve a juntar en un solo renglón para que el parser de
 * vuelos vea «(32APS)», que es lo que espera.
 */
function joinAircraftRows(rows) {
  const out = [];
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const last = row.texts.at(-1) ?? '';
    const next = rows[index + 1];
    if (last.startsWith('(') && !last.endsWith(')') && next) {
      const nextText = next.texts.join(' ');
      if (nextText.endsWith(')')) {
        out.push({ y: row.y, texts: [...row.texts.slice(0, -1), `${last}${nextText}`] });
        index += 1;
        continue;
      }
    }
    // La matrícula sola en su renglón («PS)») también pertenece al de arriba.
    if (out.length && /^[A-Z0-9]{1,3}\)$/.test(row.texts.join(''))) {
      const anterior = out.at(-1);
      anterior.texts = [...anterior.texts.slice(0, -1), `${anterior.texts.at(-1)}${row.texts.join('')}`];
      continue;
    }
    out.push({ y: row.y, texts: row.texts });
  }
  return out;
}

/**
 * Convierte una columna (las palabras de un día) en actividades.
 *
 * La primera línea de la columna es el día de la semana («Tue»); se descarta.
 *
 * @param {Array<{text: string, x: number, y: number}>} tokens palabras del día, en el orden que sea
 * @returns {Array<{ y: number, lines: string[], tokens: string[] }>} una entrada por actividad
 */
export function splitDayColumns(tokens) {
  if (!tokens?.length) return [];
  const rows = cortarPie(joinAircraftRows(groupRows(tokens)));

  const activities = [];
  let current = null;

  for (const row of rows) {
    const texts = row.texts.filter(Boolean);
    if (!texts.length) continue;

    // El día de la semana encabeza la columna y ensuciaría la primera
    // actividad («Tue SROF» → parser de códigos «Tue», y la de verdad perdida).
    if (/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/i.test(texts.join(' '))) continue;

    if (!current || startsActivity(texts)) {
      current = { y: row.y, lines: [], tokens: [] };
      activities.push(current);
    }
    current.lines.push(texts.join(' '));
    current.tokens.push(...texts);
  }

  return activities;
}

/**
 * Quita los totales del pie de página de la columna.
 *
 * «Block 06:50 04:25» y «Duty 10:50 06:25» van escritos a la izquierda de la
 * tabla, fuera de las columnas de día, pero sus horas caen justo debajo del
 * día 2 y del día 3, dentro del ancho de esas columnas. Sin esto, el último
 * vuelo del día se quedaba con dos horas de más al final y el parser lo
 * descartaba entero.
 *
 * Lo que distingue el pie no es el texto sino la separación: dentro de un día
 * los renglones van a 7 puntos y entre actividades a 13; el pie está a 180.
 * Se corta donde aparece un hueco desproporcionado con respecto al ritmo de la
 * columna.
 */
function cortarPie(rows) {
  if (rows.length < 4) return rows;
  const huecos = rows.slice(1).map((row, i) => rows[i].y - row.y).sort((a, b) => a - b);
  const tipico = huecos[Math.floor(huecos.length / 2)] || 0;
  // Dos renglones de una misma actividad están a ~7 puntos. Donde hay un
  // salto mayor (una actividad nueva, o el pie) se corta.
  const limite = Math.max(24, tipico * 3);
  for (let i = 1; i < rows.length; i += 1) {
    if (rows[i - 1].y - rows[i].y > limite) return rows.slice(0, i);
  }
  return rows;
}
