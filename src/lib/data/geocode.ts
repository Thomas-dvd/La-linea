/**
 * Recherche de lieu : coordonnées saisies telles quelles, sinon Géoplateforme IGN (adresses et communes).
 */
import { fetchJson } from "../../../Soildata/http";
import { oublierReponse } from "../stockage";

export interface GeocodeResult {
  label: string;
  context: string;
  lon: number;
  lat: number;
  type: string;
}

interface GeoplateformeResponse {
  features: {
    geometry: { coordinates: [number, number] };
    properties: { label: string; context?: string; type: string; city?: string; postcode?: string };
  }[];
}

// Un nombre décimal signé, avec point ou virgule décimale (ex. « -43,33 »).
const NOMBRE = String.raw`-?\d+(?:[.,]\d+)?`;
// Séparateur non vide : espaces, puis au plus une virgule ou un point-virgule, puis espaces.
const SEPARATEUR = String.raw`(?=[\s,;])\s*[,;]?\s*`;
// Deux nombres séparés : latitude puis longitude.
const COORDONNEES = new RegExp(`^(${NOMBRE})${SEPARATEUR}(${NOMBRE})$`);

/** Parse "43.33, 1.96" ou "43.33 1.96" (lat, lon) ou format DMS simple. */
export function parseCoordinates(q: string): { lat: number; lon: number } | null {
  const m = COORDONNEES.exec(q.trim());
  if (!m) return null;
  const a = Number.parseFloat(m[1].replace(",", "."));
  const b = Number.parseFloat(m[2].replace(",", "."));
  if (Math.abs(a) > 90 || Math.abs(b) > 180) return null;
  return { lat: a, lon: b };
}

/** Géocodage via la Géoplateforme IGN (adresses, communes, lieux-dits : France). */
export async function geocode(q: string): Promise<GeocodeResult[]> {
  const coords = parseCoordinates(q);
  if (coords) {
    return [{ label: `${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}`, context: "Coordonnées GPS", ...coords, type: "gps" }];
  }
  if (q.trim().length < 3) return [];
  const url = `https://data.geopf.fr/geocodage/search?q=${encodeURIComponent(q)}&limit=6`;
  const data = await fetchJson<GeoplateformeResponse>(url, { label: "Géocodage IGN", ttlMs: 1000 * 60 * 60 * 24 });
  if (!Array.isArray(data?.features)) {
    oublierReponse(url);
    throw new Error("Géocodage IGN : réponse invalide");
  }
  return data.features.map((f) => ({
    label: f.properties.label,
    context: f.properties.context ?? "",
    lon: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1],
    type: f.properties.type,
  }));
}
