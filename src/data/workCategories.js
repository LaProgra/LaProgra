// Categorías de día trabajado que la persona puede poner a mano.
//
// El importador sabe leer lo que trae la aerolínea, pero no todo está ahí: un
// curso que se apunta uno mismo, un vuelo que le han cambiado a última hora, un
// día de oficina. La pantalla de días libres deja marcar un día —que para el
// importador estaba libre— como trabajado, y aquí está el vocabulario de qué
// tipo de trabajo es.
//
// `type` se guarda tal cual en `schedule_events`: es el mismo campo que usan
// los importadores, así que un día marcado así cuenta como trabajado en los
// días libres, en el resumen y en el calendario sin ninguna regla especial.
//
// `hours` es la duración por defecto. El día libre no depende de ella (cualquier
// evento de trabajo descuenta el día), pero el resumen suma horas de vuelo y de
// actividad, así que conviene que sea realista. El vuelo no tiene duración fija:
// se usa la que escriba la persona.

/**
 * @typedef {{ type: string, label: string, desc: string, hours: number|null, icon: string }} WorkCategory
 */

/** @type {WorkCategory[]} */
export const WORK_CATEGORIES = [
  {
    type: "training",
    label: "Curso",
    desc: "Curso",
    hours: 6,
    icon: "GraduationCap",
  },
  {
    type: "flight",
    label: "Vuelo",
    desc: "Vuelo",
    hours: null,
    icon: "Plane",
  },
  {
    type: "positioning-road",
    label: "Posicionamiento por carretera",
    desc: "Posicionamiento por carretera",
    hours: 4,
    icon: "Car",
  },
  {
    type: "positioning-air",
    label: "Posicionamiento por aire",
    desc: "Posicionamiento por aire",
    hours: 3,
    icon: "PlaneTakeoff",
  },
  {
    type: "simulator",
    label: "Simulador",
    desc: "Simulador",
    hours: 4,
    icon: "MonitorPlay",
  },
  {
    type: "office",
    label: "Oficina",
    desc: "Oficina",
    hours: 8,
    icon: "Building2",
  },
];

const POR_TIPO = new Map(WORK_CATEGORIES.map((category) => [category.type, category]));

/**
 * Busca una categoría de trabajo por su `type`.
 *
 * @param {string} type
 * @returns {WorkCategory|null}
 */
export function getWorkCategory(type) {
  return POR_TIPO.get(String(type || "")) || null;
}

/**
 * ¿Este evento es un día marcado a mano como trabajado?
 *
 * @param {{ source?: string, type?: string }} event
 * @returns {boolean}
 */
export function isManualWorkEvent(event) {
  return Boolean(event && event.source === "manual" && POR_TIPO.has(event.type));
}

/**
 * Etiqueta corta para pintar en el calendario y en el resumen.
 *
 * @param {{ type?: string, desc?: string, description?: string, label?: string }} event
 * @returns {string}
 */
export function workEventLabel(event) {
  const category = getWorkCategory(event?.type);
  if (category) return category.label;
  return String(event?.label || event?.desc || event?.description || "Trabajo");
}
