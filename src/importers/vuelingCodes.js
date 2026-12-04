import vlgCodesCsv from "../../vlg_codes.csv?raw";

// Qué significa cada código de actividad de Vueling.
//
// El CSV es la lista de códigos de la aerolínea (lo aportó un tripulante): el
// identificador tal cual aparece en el calendario y su explicación. Lo que
// decide si un código descansa, trabaja o es una guardia es este archivo: el
// CSV dice qué es cada uno, no cómo contarlo.
//
// Antes de tener la lista, los códigos se adivinaban por parecido con otros
// (¿empieza por OFF? ¿contiene SBY?) y eso fallaba justo donde más caro sale:
// códigos de día libre que acababan contando como trabajados y le quitaban
// días libres al mes.

/**
 * @typedef {"rest"|"training"|"reserve"|"duty"|"office"|"deadhead"} VuelingCodeType
 */

// Días que no se trabajan. Es la clasificación más importante: si esto está
// mal, el total de días libres del mes está mal.
//
// Criterio: todo lo que la aerolínea da como día no trabajado, sea pagado o
// no. Los permisos y vacaciones entran aquí: no se vuela.
const REST = [
  // Vacaciones y permisos
  "VAC", // vacaciones forzosas
  "RVAC", // vacaciones voluntarias
  "NVAC", // día de vacaciones compensable
  "VPER", // seasonality voluntary permission
  "ZPER", // seasonality forced permission
  "PAT", // permiso de paternidad
  // Días libres
  "OFF", // día libre
  "AOFF", // día libre anual
  "F", // franco
  "F2", // franco
  "FR", // servicio de franco
  "EF", // franco ex ruta
  "SROF", // ROFF ganado en subasta
  "NROF", // ROFF no ganado en subasta
  "XSOF", // libre navidad sin prioridad
  "LOF4", // EBT módulo 4: día compensatorio
  "LOF5", // EBT módulo 5: día compensatorio
  "S", // swap: se cambia un día, no se trabaja
  // M (Day Memo) y RPTD (reporting time delayed on D-1) son notas que
  // acompañan al día, no servicios. Confirmado por el usuario: el día sigue
  // siendo libre.
  "M",
  "RPTD",
];

// Formación y actividad de tierra: se trabaja, pero no es un vuelo. Cuenta como
// día trabajado, y marcarlo como formación hace que el resumen no lo cuente
// como día de vuelo.
const TRAINING = [
  "ART", // annual recurrent training
  "EVAL", // evaluation SIM
  "SIMR", // SIM para revalidar experiencia reciente
  "SBTL", // scenario based training - licence
  "SBTO", // scenario based training - operator
  "FOS", // flight OPS session
  "REU", // reunión
  // eLearning: formación online, cuenta como día trabajado
  "LMSQ",
  "LMIA",
  "LMFG",
  "LMSI",
  "LMPB",
  "LMRM",
  "LMSL",
  "LMCC",
  "LMF1",
  "LMSK",
];

// Guardias: el día está comprometido aunque no se vuele.
const RESERVE = [
  "SBY", // home stand-by
  "OSBY", // out stand-by
  "3SBY", // bloque de 3 guardias
];

// El resto son días trabajados sin matiz (SSMM, D, K) o vuelos, que ni
// siquiera pasan por aquí.

// Días trabajados que se han mirado y decidido a conciencia. Existe para poder
// distinguir "esto es trabajo" de "esto no lo he mirado": si no, un código
// nuevo del CSV caería en "duty" sin que nadie se diera cuenta, que es
// exactamente el fallo silencioso que la tabla viene a evitar.
const DUTY = [
  "SSMM", // minimum services (servicios mínimos): se trabaja
  "D", // DHC. En Swiftair la "D" es descanso; en Vueling es deadhead
  "K", // annual route check 2Y (trainee)
];

const TIPO_POR_CODIGO = new Map([
  ...REST.map((code) => [code, "rest"]),
  ...TRAINING.map((code) => [code, "training"]),
  ...RESERVE.map((code) => [code, "reserve"]),
  ...DUTY.map((code) => [code, "duty"]),
]);

/**
 * Tabla de códigos: identificador -> explicación, tal cual viene en el CSV.
 *
 * @type {Map<string, string>}
 */
export const VUELING_CODES = (() => {
  const map = new Map();
  vlgCodesCsv
    .split(/\r?\n/)
    .slice(1)
    .forEach((line) => {
      // La explicación puede llevar comas, así que solo se parte por la primera.
      const separator = line.indexOf(",");
      if (separator === -1) return;
      const code = line.slice(0, separator).trim().toUpperCase();
      const explanation = line.slice(separator + 1).trim();
      if (code) map.set(code, explanation);
    });
  return map;
})();

/**
 * ¿Qué tipo de día es este código?
 *
 * Si el código no está en la lista, se responde "duty": es lo conservador y lo
 * que se hacía antes de tener la tabla. Un código nuevo sin clasificar resta un
 * día libre, que es el error que se nota y se puede corregir; darlo por libre
 * sin saberlo inflaría el mes sin que nadie lo vea.
 *
 * @param {string} code
 * @returns {VuelingCodeType}
 */
export function classifyVuelingCode(code) {
  const normalized = String(code || "").trim().toUpperCase();
  return TIPO_POR_CODIGO.get(normalized) || "duty";
}

/**
 * Explicación legible de un código, si se conoce.
 *
 * @param {string} code
 * @returns {string}
 */
export function explainVuelingCode(code) {
  return VUELING_CODES.get(String(code || "").trim().toUpperCase()) || "";
}

// Códigos del CSV que no están en ninguna de las tres listas. Existe para que un
// test avise si el día que se amplíe el CSV aparece un código nuevo sin
// clasificar: así se decide a conciencia en vez de caer en "duty" por descuido.
/** @returns {string[]} */
export function unclassifiedVuelingCodes() {
  return [...VUELING_CODES.keys()].filter((code) => !TIPO_POR_CODIGO.has(code));
}
