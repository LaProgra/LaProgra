// Los CSV de Iberia que exporta Outlook vienen en windows-1252 (el "í" de
// "Finalización" es el byte 0xED), no en UTF-8. File.text() siempre decodifica
// como UTF-8, así que los acentos llegaban como U+FFFD.
//
// Se prueban los dos en orden y gana el que no produzca caracteres de
// reemplazo. No se intenta "adivinar" por heurística de idioma: con los bytes
// de windows-1252 es suficiente, y un fichero UTF-8 con acentos reales se
// detecta bien porque decodificarlo como UTF-8 nunca deja U+FFFD.

const decoders = ["utf-8", "windows-1252"];

export async function readScheduleFile(file) {
  const buffer = new Uint8Array(await file.arrayBuffer());

  for (const encoding of decoders) {
    const text = new TextDecoder(encoding).decode(buffer);
    if (!text.includes("\uFFFD")) return text;
  }

  // Ninguno salió limpio: se queda el último intento antes que fallar.
  return new TextDecoder(decoders.at(-1)).decode(buffer);
}
