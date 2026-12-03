// Traduce los fallos de sincronización a algo que una persona pueda leer.
//
// Vive aquí, fuera de la Edge Function, porque lo usan los dos lados: la
// función al guardar el error del cron y el cliente al mostrarlo. Y porque así
// se puede probar sin levantar Deno.
//
// Regla principal: nunca incluir la URL ni el cuerpo de la respuesta. El
// enlace del calendario de Swiftair lleva el identificador de la tripulante,
// y los mensajes de error de un fetch suelen repetir la URL completa.

/**
 * @param {unknown} error
 * @returns {string}
 */
export function describeSyncError(error) {
  const message = error instanceof Error ? error.message : String(error || "");

  if (/No se han encontrado actividades/i.test(message)) {
    // Este no es un fallo técnico: el calendario llegó bien, pero no trae
    // nada a partir del mes anterior. Suele pasar con un enlace de un mes
    // viejo o de una persona que ya no vuela.
    return "El calendario no trae actividades recientes. Comprueba que el enlace sigue siendo el correcto.";
  }
  if (/HTTP 40[13]/i.test(message) || /no autorizado/i.test(message)) {
    return "El enlace del calendario ya no es válido (ha caducado o han cambiado el acceso). Crea uno nuevo desde Swiftair.";
  }
  if (/HTTP 404/i.test(message)) {
    return "El enlace del calendario ya no existe. Crea uno nuevo desde Swiftair.";
  }
  if (/HTTP 5\d\d/i.test(message)) {
    return "El servidor de Swiftair no responde bien ahora mismo. Se reintentará en la próxima actualización.";
  }
  // Antes que la red: "Demasiadas redirecciones" contiene "red" y caería en
  // el mensaje genérico de conexión.
  if (/demasiadas redirecciones|redirect/i.test(message)) {
    return "El enlace redirige demasiadas veces. Comprueba que es el enlace correcto.";
  }
  if (/\bfetch\b|network|timed? ?out|timeout|ECONN|ENOTFOUND/i.test(message)) {
    return "No se ha podido descargar el calendario (problema de red o del servidor). Se reintentará.";
  }
  if (/calendario.*(grande|tamaño)|size|too large/i.test(message)) {
    return "El calendario es demasiado grande para procesarlo.";
  }
  return "No se ha podido actualizar la programación. Reimporta el calendario desde Ajustes y, si sigue fallando, crea un enlace nuevo.";
}

/**
 * Quita cualquier rastro de la URL del calendario de un texto de error.
 * Se aplica antes de guardar nada en la base.
 *
 * @param {string} message
 * @returns {string}
 */
export function redactSyncError(message) {
  return String(message || "")
    .replace(/https?:\/\/\S+/gi, "[enlace]")
    .replace(/webcals?:\/\/\S+/gi, "[enlace]")
    .trim();
}
