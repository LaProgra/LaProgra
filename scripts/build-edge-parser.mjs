#!/usr/bin/env node
// Genera la copia TypeScript del parser para la Edge Function.
//
// Por qué una copia y no un import: Supabase despliega cada función con su
// propia carpeta como raíz. Un `import ../../../src/...` no está disponible en
// el despliegue, así que la función necesita el fichero dentro.
//
// Lo que evita que esto sea duplicación manual:
//   · la fuente es única (src/importers/swiftairParser.js)
//   · este script la regenera
//   · un test compara ambas y falla si alguien edita solo una
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const raiz = fileURLToPath(new URL("..", import.meta.url));
const fuente = `${raiz}src/importers/swiftairParser.js`;
const destino = `${raiz}supabase/functions/swiftair-sync/swiftairParser.ts`;

const cabecera = `// GENERADO — no editar a mano.
// Fuente: src/importers/swiftairParser.js
// Regenerar: npm run build:edge-parser
// Es una copia en TypeScript porque la Edge Function se despliega con su propia
// carpeta como raíz y no puede importar desde src/. Los tipos salen de los
// JSDoc de la fuente.

`;

const cuerpo = readFileSync(fuente, "utf8").replace(/^\/\/ @ts-check\n/, "");

writeFileSync(destino, cabecera + cuerpo, "utf8");
console.log(`Generado ${destino.replace(raiz, "")}`);
