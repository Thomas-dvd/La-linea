/**
 * Dessin d'une parcelle tracée à la main : géométries d'aperçu pendant le tracé
 * et parcelle personnalisée créée à la validation.
 */
import type { RpgFeature } from "../../lib/data/rpg";
import { areaHa } from "../../lib/geo";

type Point = [number, number];

/** Polygone fermé à partir des sommets (le premier sommet est répété à la fin). */
function polygoneFerme(points: Point[]): GeoJSON.Polygon {
  return { type: "Polygon", coordinates: [[...points, points[0]]] };
}

/** Aperçu du tracé : les sommets, puis un segment (2 points) ou le polygone (3 points et plus). */
export function apercuTrace(points: Point[]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = points.map((pt) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: pt },
    properties: {},
  }));
  if (points.length === 2) {
    features.push({ type: "Feature", geometry: { type: "LineString", coordinates: points }, properties: {} });
  } else if (points.length >= 3) {
    features.push({ type: "Feature", geometry: polygoneFerme(points), properties: {} });
  }
  return { type: "FeatureCollection", features };
}

/** Parcelle personnalisée issue du tracé, avec sa surface arrondie au centième d'hectare. */
export function parcelleTracee(points: Point[]): RpgFeature {
  const geometry = polygoneFerme(points);
  const ha = Math.round(areaHa(geometry) * 100) / 100;
  return {
    type: "Feature",
    geometry,
    properties: {
      id_parcel: `CUSTOM_${crypto.randomUUID().slice(0, 8)}`,
      surf_parc: ha,
      code_cultu: "Parcelle tracée",
      code_group: "",
      source: "Tracé manuel",
    },
  };
}
