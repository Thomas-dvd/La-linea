/**
 * Chargement des parcelles RPG IGN par cases de la grille, selon la vue courante :
 * chaque case n'est demandée qu'une fois, et redemandée seulement après un échec.
 */
import type * as maplibregl from "maplibre-gl";
import type { GeoJSONSource } from "maplibre-gl";
import { fetchRpgInBbox, RPG_LATEST, type RpgFeature } from "../../lib/data/rpg";
import { CELL, MIN_RPG_ZOOM } from "./style";

export interface EtatChargement {
  rpgFeatures: Map<string, RpgFeature>;
  loadedCells: Set<string>;
  /** Carte courante, relue au retour de chaque requête (elle a pu être détruite entre-temps). */
  carte: () => maplibregl.Map | null;
  /** Variation du nombre de cases en cours de chargement. */
  enCours: (delta: number) => void;
  erreur: (enErreur: boolean) => void;
}

/** Cases de la grille couvrant la vue et pas encore demandées (marquées demandées au passage). */
function nouvellesCases(m: maplibregl.Map, loadedCells: Set<string>): [number, number][] {
  const b = m.getBounds();
  const x0 = Math.floor(b.getWest() / CELL);
  const x1 = Math.floor(b.getEast() / CELL);
  const y0 = Math.floor(b.getSouth() / CELL);
  const y1 = Math.floor(b.getNorth() / CELL);
  const cells: [number, number][] = [];
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const key = `${x}:${y}`;
      if (!loadedCells.has(key)) {
        loadedCells.add(key);
        cells.push([x, y]);
      }
    }
  }
  return cells;
}

/** Ajoute les parcelles reçues au cache et republie toute la source « rpg ». */
function publierParcelles(e: EtatChargement, features: RpgFeature[]) {
  e.erreur(false);
  for (const f of features) {
    if (f.properties?.id_parcel) e.rpgFeatures.set(String(f.properties.id_parcel), f);
  }
  const src = e.carte()?.getSource("rpg") as GeoJSONSource | undefined;
  void src?.setData({ type: "FeatureCollection", features: Array.from(e.rpgFeatures.values()) });
}

/** Demande une case de la grille au service RPG. */
function chargerCase(e: EtatChargement, x: number, y: number) {
  const bbox: [number, number, number, number] = [x * CELL, y * CELL, (x + 1) * CELL, (y + 1) * CELL];
  fetchRpgInBbox(bbox, RPG_LATEST)
    .then((features) => publierParcelles(e, features))
    .catch(() => {
      // La case sera redemandée au prochain déplacement de la carte
      e.loadedCells.delete(`${x}:${y}`);
      e.erreur(true);
    })
    .finally(() => e.enCours(-1));
}

/** Charge les cases manquantes de la vue courante, si le zoom est suffisant. */
export function chargerRpgVisible(m: maplibregl.Map, e: EtatChargement) {
  if (m.getZoom() < MIN_RPG_ZOOM) return;
  const cells = nouvellesCases(m, e.loadedCells);
  if (!cells.length) return;
  e.enCours(cells.length);
  for (const [x, y] of cells) chargerCase(e, x, y);
}
