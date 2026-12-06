import type { Feature, FeatureCollection, Polygon } from "geojson";
import type { ParcelGeometry } from "../types";
import { fetchJson } from "../../../Soildata/http";
import { RPG_CROP_LABELS } from "./rpgCodes";
import { oublierReponse } from "../stockage";

/** Registre Parcellaire Graphique : API Carto IGN (module RPG v2). */
const API = "https://apicarto.ign.fr/api/rpg/v2";
/** Millésimes publiés, du plus récent au plus ancien. */
export const RPG_YEARS = [2024, 2023, 2022] as const;
export const RPG_LATEST = RPG_YEARS[0];

export interface RpgProps {
  id_parcel: string;
  surf_parc: number;
  code_cultu: string;
  code_group: string;
  culture_d1?: string | null;
  culture_d2?: string | null;
  source?: string;
  proba?: number;
  history?: { year: number; code: string }[];
}
export type RpgFeature = Feature<ParcelGeometry, RpgProps>;

export const RPG_GROUP_LABELS: Record<string, string> = {
  "1": "Blé tendre",
  "2": "Maïs grain et ensilage",
  "3": "Orge",
  "4": "Autres céréales",
  "5": "Colza",
  "6": "Tournesol",
  "7": "Autres oléagineux",
  "8": "Protéagineux",
  "9": "Plantes à fibres",
  "11": "Gel (surfaces sans production)",
  "14": "Riz",
  "15": "Légumineuses à grains",
  "16": "Fourrage",
  "17": "Estives et landes",
  "18": "Prairies permanentes",
  "19": "Prairies temporaires",
  "20": "Vergers",
  "21": "Vignes",
  "22": "Fruits à coque",
  "23": "Oliviers",
  "24": "Autres cultures industrielles",
  "25": "Légumes ou fleurs",
  "26": "Canne à sucre",
  "28": "Divers",
};

/** Couleur cartographique par groupe de cultures RPG. */
export const RPG_GROUP_COLORS: Record<string, string> = {
  "1": "#e9c46a", "2": "#f4a261", "3": "#d9b86c", "4": "#c9a227", "5": "#f6e05e",
  "6": "#f9c74f", "7": "#e0c341", "8": "#90be6d", "9": "#a3b18a", "11": "#bcb8b1",
  "14": "#8ecae6", "15": "#76c893", "16": "#52b788", "17": "#a7c957", "18": "#40916c",
  "19": "#74c69d", "20": "#e76f51", "21": "#9d4edd", "22": "#bc6c25", "23": "#606c38",
  "24": "#dda15e", "25": "#ff7b7b", "26": "#b5e48c", "28": "#adb5bd",
};

export function cropLabel(code?: string | null): string {
  if (!code) return "Non déclarée";
  return RPG_CROP_LABELS[code] ?? code;
}
/** Libellé court pour les titres et la carte : sans la précision entre parenthèses, coupé au premier « - » s'il reste long */
export function cropLabelCourt(code?: string | null): string {
  const long = cropLabel(code);
  const sansParentheses = long.replace(/\s*\([^)]*\)/g, "").trim();
  if (sansParentheses.length <= 32) return sansParentheses;
  const tete = sansParentheses.split(" - ")[0].trim();
  return tete.length <= 40 ? tete : `${tete.slice(0, 38).trimEnd()}…`;
}
export function groupLabel(code?: string | null): string {
  if (!code) return "n.d.";
  return RPG_GROUP_LABELS[code] ?? `Groupe ${code}`;
}

function bboxPolygon([w, s, e, n]: [number, number, number, number]): Polygon {
  return { type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] };
}

async function query(year: number, geom: object, start = 0): Promise<FeatureCollection<ParcelGeometry, RpgProps>> {
  const url = `${API}?annee=${year}&geom=${encodeURIComponent(JSON.stringify(geom))}${start ? `&_start=${start}` : ""}`;
  const fc = await fetchJson<FeatureCollection<ParcelGeometry, RpgProps>>(url, {
    label: `RPG ${year} (IGN)`,
    timeoutMs: 40000,
    ttlMs: 1000 * 60 * 60 * 24 * 30,
  });
  // Réponse 200 mais sans parcelles (maintenance, erreur) : ne pas la garder 30 jours en cache
  if (!Array.isArray(fc?.features)) {
    oublierReponse(url);
    throw new Error(`RPG ${year} (IGN) : réponse invalide`);
  }
  return fc;
}

async function fetchComplementInBbox(bbox: [number, number, number, number]): Promise<RpgFeature[]> {
  // Le serveur du RPG complété n'existe qu'en développement (proxy Vite) : inutile de l'appeler en ligne
  if (!import.meta.env.DEV) return [];
  try {
    const [w, s, e, n] = bbox.map((v) => Math.round(v * 1e5) / 1e5);
    const fc = await fetchJson<FeatureCollection<ParcelGeometry, RpgProps>>(
      `/api/rpg-complement?bbox=${w},${s},${e},${n}`,
      { label: "RPG Complété 2023", timeoutMs: 12000, retries: 0, ttlMs: 1000 * 60 * 60 * 24 * 30 },
    );
    return (fc.features ?? []) as RpgFeature[];
  } catch {
    // Repli silencieux si le serveur local RPG complété n'est pas lancé
    return [];
  }
}

/** Parcelles RPG intersectant une emprise : RPG officiel IGN + complément hors PAC (2023). */
export async function fetchRpgInBbox(
  bbox: [number, number, number, number],
  year: number = RPG_LATEST,
  maxFeatures = 3000,
): Promise<RpgFeature[]> {
  const geom = bboxPolygon(bbox.map((v) => Math.round(v * 1e5) / 1e5) as [number, number, number, number]);
  const ignPromise = (async () => {
    const out: RpgFeature[] = [];
    let start = 0;
    for (;;) {
      const page = await query(year, geom, start);
      out.push(...(page.features as RpgFeature[]));
      const total = (page as unknown as { totalFeatures?: number }).totalFeatures ?? out.length;
      start += page.features.length;
      if (page.features.length === 0 || start >= total || out.length >= maxFeatures) break;
    }
    return out;
  })();

  const [ignFeatures, compFeatures] = await Promise.all([ignPromise, fetchComplementInBbox(bbox)]);
  return [...ignFeatures, ...compFeatures];
}

/** Parcelle RPG contenant un point, en remontant les millésimes si besoin (puis repli hors PAC). */
export async function fetchRpgAtPoint(lon: number, lat: number): Promise<{ feature: RpgFeature; year: number } | null> {
  for (const year of RPG_YEARS) {
    const fc = await query(year, { type: "Point", coordinates: [lon, lat] });
    if (fc.features.length) return { feature: fc.features[0] as RpgFeature, year };
  }
  try {
    const fc = await fetchJson<FeatureCollection<ParcelGeometry, RpgProps>>(
      `/api/rpg-complement?lon=${lon.toFixed(6)}&lat=${lat.toFixed(6)}`,
      { label: "RPG Complété 2023", timeoutMs: 8000, retries: 0 },
    );
    if (fc.features?.length) return { feature: fc.features[0] as RpgFeature, year: 2023 };
  } catch {
    // Repli silencieux
  }
  return null;
}

/** Historique cultural d'une parcelle : culture déclarée au même endroit sur chaque millésime. */
export async function fetchRpgHistory(lon: number, lat: number): Promise<{ year: number; code: string; group: string }[]> {
  const results = await Promise.allSettled(
    RPG_YEARS.map(async (year) => {
      const fc = await query(year, { type: "Point", coordinates: [lon, lat] });
      const f = fc.features[0];
      return f ? { year, code: f.properties.code_cultu, group: f.properties.code_group } : null;
    }),
  );
  return results
    .flatMap((r) => (r.status === "fulfilled" && r.value ? [r.value] : []))
    .sort((a, b) => b.year - a.year);
}
