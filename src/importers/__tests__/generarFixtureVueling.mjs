// Genera el PDF sintético que usa el test del importador de Vueling.
//
// No se usa un PDF real: el repo es público y una programación de tripulante
// lleva nombre, ID y todos sus vuelos. Este lo dibuja con la misma forma
// (columnas por día, actividades apiladas, el avión partido en dos, llegadas
// con prefijo E y los totales al pie), pero con datos inventados.
//
//   node src/importers/__tests__/generarFixtureVueling.mjs
import { writeFileSync } from "node:fs";
import { jsPDF } from "jspdf";

const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
doc.setFont("helvetica", "normal");
doc.setFontSize(9);
doc.text("Vueling Airlines, S.A.", 20, 34);
doc.setFontSize(11);
doc.text("PERSONAL CREW SCHEDULE FROM 04/01/2027 TO 04/30/2027", 370, 34);
doc.setFontSize(9);
doc.text("Mon, Apr 01, 2027", 20, 50);
doc.text("All times in UTC, Actual, showing crew check-in/check-out times", 438, 50);
doc.text("NAME: TRIPULANTE DE PRUEBA", 20, 74);
doc.text("ID: 99999 (BCN FO)", 20, 89);

// 30 columnas de 25 puntos, igual que el calendario de verdad.
const centros = Array.from({ length: 30 }, (_, i) => 47 + i * 25);
const centrado = (texto, centro) => centro - doc.getTextWidth(texto) / 2;

doc.setFontSize(8);
centros.forEach((centro, i) => {
  const dia = `Apr${String(i + 1).padStart(2, "0")}`;
  doc.text(dia, centrado(dia, centro), 120);
});
const diasSemana = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
centros.forEach((centro, i) => {
  const dia = diasSemana[i % 7];
  doc.text(dia, centrado(dia, centro), 128);
});

doc.setFontSize(7);
const colocar = (dia, actividades) => {
  const centro = centros[dia - 1];
  let y = 141;
  for (const actividad of actividades) {
    for (const texto of actividad) {
      doc.text(texto, centrado(texto, centro), y);
      y += 7.2;
    }
  }
};
const vuelo = (numero, firma, salida, origen, destino, llegada) => [
  ...(firma ? [numero, firma, salida, origen, destino, llegada] : [numero, salida, origen, destino, llegada]),
  "(32A",
  "PS)",
];

colocar(1, [["SROF"]]);
colocar(2, [
  vuelo("7100", "12:40", "A13:24", "BCN", "BRU", "E15:26"),
  vuelo("7101", "", "S16:20", "BRU", "BCN", "E18:23"),
  vuelo("7204", "", "S19:35", "BCN", "ALG", "E20:48"),
  vuelo("7205", "", "S21:50", "ALG", "BCN", "E23:13"),
]);
colocar(3, [
  vuelo("7300", "15:10", "S16:05", "BCN", "LGW", "S18:20"),
  vuelo("7301", "", "S19:05", "LGW", "BCN", "S21:15"),
]);
colocar(4, [["RVAC"]]);
colocar(5, [["VPER"]]);
colocar(6, [["PAT"]]);

// Totales del pie, fuera de las columnas de día.
doc.text("Block", 24, 540);
doc.text("06:50", 74 - doc.getTextWidth("06:50") / 2, 540);
doc.text("Duty", 25, 555);

const destino = new URL("./fixtures/vueling-calendario.pdf", import.meta.url);
writeFileSync(destino, Buffer.from(doc.output("arraybuffer")));
console.log("escrito", destino.pathname);
