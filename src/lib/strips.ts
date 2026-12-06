/**
 * Découpage d'une parcelle en bandes parallèles orientées (cultures en bandes), et surface de chaque bande.
 */
import intersect from "@turf/intersect";
import { featureCollection, polygon as turfPolygon } from "@turf/helpers";
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import type { ParcelGeometry } from "./types";
import { areaHa, centroidOf } from "./geo";

export interface StripSpec {
  name: string;
  widthM: number;
  heightM: number;
  color: string;
}

export interface StripProps {
  name: string;
  color: string;
  heightM: number;
  index: number;
}

/**
 * Découpe une parcelle en bandes parallèles (largeurs répétées selon le motif).
 * `bearingDeg` : direction des bandes (0 = nord-sud). Pour lutter contre l'érosion,
 * orienter les bandes perpendiculairement à la pente (courbes de niveau) : bearing = exposition + 90°.
 */
export function stripPlan(geometry: ParcelGeometry, pattern: StripSpec[], bearingDeg: number): FeatureCollection<Polygon | MultiPolygon, StripProps> {
  const [cx, cy] = centroidOf(geometry);
  const kx = 111320 * Math.cos((cy * Math.PI) / 180);
  const ky = 110540;
  const th = (bearingDeg * Math.PI) / 180;
  // repère local : u = perpendiculaire aux bandes, v = le long des bandes
  const toLocal = ([x, y]: number[]) => {
    const dx = (x - cx) * kx, dy = (y - cy) * ky;
    return [dx * Math.cos(th) - dy * Math.sin(th), dx * Math.sin(th) + dy * Math.cos(th)];
  };
  const toGeo = ([u, v]: number[]): [number, number] => {
    const dx = u * Math.cos(th) + v * Math.sin(th);
    const dy = -u * Math.sin(th) + v * Math.cos(th);
    return [cx + dx / kx, cy + dy / ky];
  };
  const rings = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
  for (const poly of rings) for (const p of poly[0]) {
    const [u, v] = toLocal(p);
    umin = Math.min(umin, u); umax = Math.max(umax, u); vmin = Math.min(vmin, v); vmax = Math.max(vmax, v);
  }
  const valid = pattern.filter((s) => s.widthM > 0);
  const out: Feature<Polygon | MultiPolygon, StripProps>[] = [];
  if (!valid.length) return featureCollection(out);
  const parcel: Feature<ParcelGeometry> = { type: "Feature", geometry, properties: {} };
  let u = umin;
  let i = 0;
  let guard = 0;
  while (u < umax && guard++ < 5000) {
    const s = valid[i % valid.length];
    const u2 = Math.min(umax, u + s.widthM);
    const rect = turfPolygon([[toGeo([u, vmin - 5]), toGeo([u2, vmin - 5]), toGeo([u2, vmax + 5]), toGeo([u, vmax + 5]), toGeo([u, vmin - 5])]]);
    const cut = intersect(featureCollection([parcel as Feature<Polygon | MultiPolygon>, rect]));
    if (cut) out.push({ ...cut, properties: { name: s.name, color: s.color, heightM: s.heightM, index: i } } as Feature<Polygon | MultiPolygon, StripProps>);
    u = u2;
    i++;
  }
  return featureCollection(out);
}

/** Surfaces par composante d'un plan en bandes. */
export function stripAreas(fc: FeatureCollection<Polygon | MultiPolygon, StripProps>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of fc.features) out[f.properties.name] = (out[f.properties.name] ?? 0) + areaHa(f.geometry);
  return out;
}
