import turfArea from "@turf/area";
import turfBbox from "@turf/bbox";
import turfCentroid from "@turf/centroid";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import type { ParcelGeometry } from "./types";
import { arrondi, nombreFr } from "./format";

export const areaHa = (g: ParcelGeometry) => turfArea({ type: "Feature", geometry: g, properties: {} }) / 10000;

/**
 * Surface d'une parcelle en hectares : celle déclarée au RPG quand elle existe, sinon celle du tracé.
 * Les parcelles tracées à la main ou hors PAC n'ont pas de surface déclarée (0) : on la calcule.
 */
export const surfaceParcelleHa = (p: { geometry: ParcelGeometry; properties: { surf_parc: number } }) =>
  p.properties.surf_parc > 0 ? p.properties.surf_parc : areaHa(p.geometry);

export const centroidOf = (g: ParcelGeometry): [number, number] =>
  turfCentroid({ type: "Feature", geometry: g, properties: {} }).geometry.coordinates as [number, number];

export const bboxOf = (g: ParcelGeometry) => turfBbox(g) as [number, number, number, number];

/** Grille régulière de points à l'intérieur de la parcelle (pour le relief). */
export function sampleInside(g: ParcelGeometry, target = 36): [number, number][] {
  const [w, s, e, n] = bboxOf(g);
  const side = Math.ceil(Math.sqrt(target * 1.6));
  const pts: [number, number][] = [];
  for (let i = 0; i <= side; i++) {
    for (let j = 0; j <= side; j++) {
      const p: [number, number] = [w + ((e - w) * i) / side, s + ((n - s) * j) / side];
      if (booleanPointInPolygon(p, g)) pts.push(p);
    }
  }
  const c = centroidOf(g);
  if (pts.length < 3) return [c, [w, s], [e, n], [w, n], [e, s]];
  return pts.slice(0, 100);
}

// Valeur absente, infinie ou NaN : « n.d. » ; une petite valeur négative arrondie à zéro n'affiche pas « -0 »
export const fmt = (n: number | null | undefined, digits = 0) => nombreFr(n, digits, "n.d.", digits);
export const eur = (n: number | null | undefined) => {
  const r = arrondi(n, 0);
  return r == null ? "n.d." : r.toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
};
export const doyToDate = (doy: number | null) => {
  if (doy == null) return "n.d.";
  const d = new Date(Date.UTC(2023, 0, doy));
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" });
};
