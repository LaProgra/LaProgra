import airportsCsv from "../../airports.csv?raw";

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const character = text[i];

    if (character === '"' && text[i + 1] === '"' && quoted) {
      cell += '"';
      i += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === "," && !quoted) {
      row.push(cell.trim());
      cell = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += character;
    }
  }

  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

const airportRows = parseCsvRows(airportsCsv).slice(1);
const airportCityByIata = new Map();
const airportTimeZoneByIata = new Map();

airportRows.forEach((row) => {
  const iata = (row[0] || "").trim().toUpperCase();
  if (!iata) return;

  const city = (row[1] || "").trim();
  const timeZone = (row[2] || "").trim();
  if (city) airportCityByIata.set(iata, city);
  if (timeZone) airportTimeZoneByIata.set(iata, timeZone);
});

export function getAirportCity(iata) {
  return airportCityByIata.get(iata.trim().toUpperCase()) || "";
}

export function getAirportTimeZone(iata) {
  return airportTimeZoneByIata.get(iata.trim().toUpperCase()) || "";
}

// Las coordenadas solo las necesita el mapa del resumen, así que viven en su
// propio CSV (206 KB). Se descarga la primera vez que se piden y no viaja en el
// bundle que carga la app.
let airportCoordinates = null;

async function loadAirportCoordinates() {
  if (!airportCoordinates) {
    const { default: coordinatesCsv } = await import("../../airport-coordinates.csv?raw");
    airportCoordinates = new Map();
    parseCsvRows(coordinatesCsv)
      .slice(1)
      .forEach((row) => {
        const iata = (row[0] || "").trim().toUpperCase();
        const latitude = Number(row[1]);
        const longitude = Number(row[2]);
        if (iata && Number.isFinite(latitude) && Number.isFinite(longitude)) {
          airportCoordinates.set(iata, { latitude, longitude });
        }
      });
  }
  return airportCoordinates;
}

export async function getAirportCoordinates(iata) {
  const coordinates = await loadAirportCoordinates();
  return coordinates.get(iata.trim().toUpperCase()) || null;
}
