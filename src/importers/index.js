import {
  getAirportCity,
  getAirportTimeZone,
  importIberiaSchedule,
} from "./iberiaScheduleImporter";
import { importSwiftairSchedule } from "./swiftairScheduleImporter";

export { getAirportCity, getAirportTimeZone };
window.getAirportCity = getAirportCity;

// Vueling se carga aparte: su importador arrastra pdfjs (~1 MB), y la mayoría
// de las sesiones no lo usan nunca.
async function importVuelingSchedule(input) {
  const { extractCrewSchedule } = await import("./vuelingScheduleImporter");
  return extractCrewSchedule(input);
}

const scheduleImporters = {
  Iberia: importIberiaSchedule,
  Swiftair: importSwiftairSchedule,
  Vueling: importVuelingSchedule,
};

// Cómo se importa la programación de cada aerolínea. Las aerolíneas nuevas sin
// entrada usan CSV por defecto.
const scheduleImportMethods = {
  Iberia: "csv",
  Swiftair: "webcal",
  Vueling: "pdf",
};

export function getScheduleImportMethod(airline) {
  return scheduleImportMethods[airline] || "csv";
}

export async function importSchedule(input, airline) {
  const importer = scheduleImporters[airline];
  if (!importer) {
    throw new Error(`No hay un importador disponible para ${airline}.`);
  }
  return importer(input);
}
