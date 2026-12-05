import type { Feature, MultiPolygon, Polygon } from "geojson";
import type { RpgFeature } from "./rpg";

/**
 * RPG complété 2023 (INRAE US ODR) : parcelles agricoles hors déclarations PAC
 * (vignes, vergers, maraîchage…), absentes du RPG officiel de l'IGN.
 *
 * Servi en tuiles vectorielles PMTiles statiques (Vercel Blob), lues par plages HTTP :
 * aucun serveur à faire tourner. Construction : scripts/build_rpg_complement_tiles.py.
 */
export const RPGC_URL: string =
  import.meta.env.VITE_RPGC_PMTILES_URL ||
  "https://cxsmyaq53behwfw5.public.blob.vercel-storage.com/tiles/rpg_complement_2023.pmtiles";
export const RPGC_SOURCE_LAYER = "parcels";
export const RPGC_LABEL = "RPG complété 2023 (hors PAC)";
export const RPGC_ID_PREFIX = "COMP_";

/** Millésimes RPG conservés dans les tuiles (h22 = culture déclarée en 2022, etc.). */
const HISTORY_KEYS = [
  ["h22", 2022],
  ["h21", 2021],
  ["h20", 2020],
  ["h19", 2019],
  ["h18", 2018],
] as const;

/**
 * Reconstitue une parcelle à partir de ses morceaux de tuiles (découpés sans recouvrement)
 * en une seule géométrie, avec les attributs au format RPG de l'application.
 */
export function complementFeature(pieces: Pick<Feature, "geometry" | "properties">[]): RpgFeature | null {
  if (!pieces.length) return null;
  const p = pieces[0].properties as Record<string, string | number | undefined>;
  const polys: Polygon["coordinates"][] = [];
  const seen = new Set<string>();
  for (const f of pieces) {
    const g = f.geometry as Polygon | MultiPolygon;
    const parts = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    for (const part of parts) {
      const key = JSON.stringify(part[0]?.slice(0, 3));
      if (seen.has(key)) continue; // même morceau présent dans deux requêtes
      seen.add(key);
      polys.push(part);
    }
  }
  if (!polys.length) return null;
  const geometry: Polygon | MultiPolygon = polys.length === 1 ? { type: "Polygon", coordinates: polys[0] } : { type: "MultiPolygon", coordinates: polys };
  const history = HISTORY_KEYS.flatMap(([k, year]) => (p[k] ? [{ year, code: String(p[k]) }] : []));
  return {
    type: "Feature",
    geometry,
    properties: {
      id_parcel: `${RPGC_ID_PREFIX}${p.id}`,
      surf_parc: Number(p.ha ?? 0),
      code_cultu: String(p.cult ?? "Parcelle hors PAC"),
      code_group: p.grp != null ? String(p.grp) : "",
      source: RPGC_LABEL,
      proba: p.p != null ? Number(p.p) : undefined,
      history,
    },
  };
}
