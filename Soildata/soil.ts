import type { SoilProfile } from "../src/lib/types";
import { fetchJson } from "./http";

/** SoilGrids 2.0 (ISRIC) — prédictions à 250 m, moyenne pondérée 0–30 cm. */
interface SoilGridsResponse {
  properties: {
    layers: {
      name: string;
      unit_measure: { d_factor: number };
      depths: { label: string; range: { top_depth: number; bottom_depth: number }; values: { mean: number | null } }[];
    }[];
  };
}

const PROPS = ["phh2o", "clay", "sand", "silt", "soc", "nitrogen", "bdod", "cec", "cfvo"] as const;
const DEPTHS = ["0-5cm", "5-15cm", "15-30cm"];

/** Sols très argileux (argile ≥ 40 %) : la fraction dominante après l'argile précise la classe. */
function classeArgileuse(sand: number, silt: number): string {
  if (silt >= 40) return "Argile limoneuse";
  if (sand >= 45) return "Argile sableuse";
  return "Argile";
}

/** Sols argileux moyens (27 % ≤ argile < 40 %) : le sable l'emporte sur le limon pour nommer la classe. */
function classeLimonArgileuse(sand: number, silt: number): string {
  if (sand > 45) return "Argile sableuse";
  if (silt >= 40) return "Limon argileux fin";
  return "Limon argileux";
}

/** Classe texturale USDA simplifiée (triangle des textures). */
export function textureClass(clay: number, sand: number, silt: number): string {
  if (clay >= 40) return classeArgileuse(sand, silt);
  if (clay >= 27) return classeLimonArgileuse(sand, silt);
  if (clay >= 20 && sand > 45) return "Limon sablo-argileux";
  if (silt >= 80 && clay < 12) return "Limon fin";
  if (silt >= 50) return "Limon";
  if (sand >= 85) return "Sable";
  if (sand >= 70) return "Sable limoneux";
  if (sand >= 52) return "Limon sableux";
  return "Limon équilibré";
}

export interface ExtendedSoilProfile extends SoilProfile {
  coarseFragmentsPct: number | null;
  organicMatterPct: number;
  drainageClass: "filtrant" | "modere" | "hydromorphe";
  availableWaterCapacityMm: number;
}

/**
 * Budget total de SoilGrids, requête de repli à 300 m comprise. Le profil de parcelle attend exactement
 * ce délai avant de passer aux données de secours : les deux valeurs viennent de cette constante.
 * ISRIC limite à 5 requêtes par minute : une nouvelle tentative après un 429 ne tiendrait pas dans le budget.
 */
export const SOILGRIDS_DELAI_MS = 15000;

async function querySoilGrids(lon: number, lat: number, timeoutMs: number): Promise<SoilGridsResponse> {
  // Résolution SoilGrids = 250 m (~0,0025°) : 3 décimales (~110 m) maximisent le cache et évitent le rate-limit ISRIC (5 req/min).
  const params = new URLSearchParams({ lon: lon.toFixed(3), lat: lat.toFixed(3), value: "mean" });
  PROPS.forEach((p) => params.append("property", p));
  DEPTHS.forEach((d) => params.append("depth", d));
  return fetchJson<SoilGridsResponse>(
    `https://rest.isric.org/soilgrids/v2.0/properties/query?${params}`,
    {
      label: "SoilGrids (ISRIC)",
      timeoutMs,
      retries: 0,
      ttlMs: 1000 * 60 * 60 * 24 * 90,
      valider: (d) => {
        if (!Array.isArray(d?.properties?.layers)) throw new Error("réponse invalide");
      },
    },
  );
}

function extractLayerMean(data: SoilGridsResponse, name: string): number | null {
  const layer = data.properties.layers.find((l) => l.name === name);
  if (!layer) return null;
  let sum = 0;
  let w = 0;
  for (const d of layer.depths) {
    if (d.values.mean == null) continue;
    const thick = d.range.bottom_depth - d.range.top_depth;
    sum += (d.values.mean / layer.unit_measure.d_factor) * thick;
    w += thick;
  }
  return w ? sum / w : null;
}

/** Drainage estimé par la texture : sableux = filtrant, très argileux = hydromorphe, sinon modéré. */
function classeDrainage(sand: number, clay: number): ExtendedSoilProfile["drainageClass"] {
  if (sand >= 65) return "filtrant";
  if (clay >= 40) return "hydromorphe";
  return "modere";
}

export async function fetchSoil(lon: number, lat: number, delaiMs = SOILGRIDS_DELAI_MS): Promise<ExtendedSoilProfile> {
  const echeance = Date.now() + delaiMs;
  const restant = () => {
    const ms = echeance - Date.now();
    if (ms < 500) throw new Error(`SoilGrids (ISRIC) : délai dépassé (${Math.round(delaiMs / 1000)} s)`);
    return ms;
  };
  let data = await querySoilGrids(lon, lat, restant());
  let ph = extractLayerMean(data, "phh2o");
  let clay = extractLayerMean(data, "clay");
  let sand = extractLayerMean(data, "sand");
  let silt = extractLayerMean(data, "silt");

  // Repli à ~300 m si le pixel exact tombe sur un masque urbain ou un cours d'eau
  if (ph == null || clay == null || sand == null || silt == null) {
    data = await querySoilGrids(lon + 0.003, lat + 0.002, restant());
    ph = extractLayerMean(data, "phh2o");
    clay = extractLayerMean(data, "clay");
    sand = extractLayerMean(data, "sand");
    silt = extractLayerMean(data, "silt");
  }

  if (ph == null || clay == null || sand == null || silt == null) {
    throw new Error("SoilGrids : pas de prédiction à cet endroit (zone urbaine, eau ou hors couverture).");
  }
  const get = (name: string) => extractLayerMean(data, name);
  const socGkg = get("soc") ?? 0;
  const cfvo = get("cfvo");
  const coarseFragmentsPct = cfvo != null ? Math.round(cfvo * 10) / 10 : null;
  const organicMatterPct = Math.round(socGkg * 0.1724 * 100) / 100;
  const drainageClass = classeDrainage(sand, clay);
  // Réserve utile (RU) estimée sur 1 m de sol à partir de la texture (mm/m, ordre de grandeur FAO-56 / Jamagne)
  // Limon : ~180–200 mm/m, Argile : ~150 mm/m, Sable : ~80 mm/m, réduite par la pierrosité.
  const awcPerM = 1.9 * silt + 1.45 * clay + 0.75 * sand;
  const awcMm = Math.round(Math.max(55, Math.min(230, awcPerM * (1 - (coarseFragmentsPct ?? 0) / 100))));

  return {
    ph,
    clayPct: clay,
    sandPct: sand,
    siltPct: silt,
    socGkg,
    nitrogenGkg: get("nitrogen") ?? 0,
    bulkDensity: get("bdod") ?? 0,
    cec: get("cec") ?? undefined,
    coarseFragmentsPct,
    organicMatterPct,
    drainageClass,
    availableWaterCapacityMm: awcMm,
    textureClass: textureClass(clay, sand, silt),
    source: "SoilGrids 2.0 (ISRIC, CC-BY 4.0), moyenne 0–30 cm, résolution 250 m",
  };
}
