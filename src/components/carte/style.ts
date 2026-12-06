/**
 * Style de base de la carte (fonds IGN, relief, bâtiments 3D), constantes de cadrage et
 * fonctions utilitaires partagées par SearchMap et ses modules.
 */
import type * as maplibregl from "maplibre-gl";
import type { StyleSpecification } from "maplibre-gl";
import union from "@turf/union";
import { featureCollection } from "@turf/helpers";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import type { RpgFeature } from "../../lib/data/rpg";

/** URL d'une couche WMTS de la Géoplateforme IGN. */
const WMTS = (layer: string, fmt: string, style = "normal") =>
  `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=${style}&TILEMATRIXSET=PM&FORMAT=${fmt}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;

/** Style initial : plan, orthophoto, ombrage du relief et bâtiments en volume. */
export const BASE_STYLE: StyleSpecification = {
  version: 8,
  glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
  sources: {
    ortho: {
      type: "raster",
      tiles: [WMTS("ORTHOIMAGERY.ORTHOPHOTOS", "image/jpeg")],
      tileSize: 256,
      maxzoom: 19,
      attribution: "© IGN, Géoplateforme",
    },
    plan: {
      type: "raster",
      tiles: [WMTS("GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2", "image/png")],
      tileSize: 256,
      maxzoom: 18,
      attribution: "© IGN, Plan IGN",
    },
    bdtopo: {
      type: "vector",
      tiles: ["https://data.geopf.fr/tms/1.0.0/BDTOPO/{z}/{x}/{y}.pbf"],
      minzoom: 15,
      maxzoom: 19,
      attribution: "Bâtiments © IGN BD TOPO",
    },
    dem: {
      type: "raster-dem",
      tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
      encoding: "terrarium",
      tileSize: 256,
      maxzoom: 14,
      attribution: "Relief : Mapzen Terrain Tiles (SRTM, Copernicus…)",
    },
  },
  layers: [
    { id: "plan", type: "raster", source: "plan", layout: { visibility: "none" } },
    { id: "ortho", type: "raster", source: "ortho" },
    {
      id: "hillshade",
      type: "hillshade",
      source: "dem",
      paint: { "hillshade-exaggeration": 0.25, "hillshade-shadow-color": "#19170F" },
    },
    {
      id: "buildings-3d",
      type: "fill-extrusion",
      source: "bdtopo",
      "source-layer": "batiment",
      minzoom: 14.5,
      layout: { visibility: "none" },
      paint: {
        "fill-extrusion-color": [
          "match",
          ["get", "nature"],
          ["Bâtiment agricole", "Silo", "Serre"],
          "#d9cdb4",
          "#ebe6dc",
        ],
        "fill-extrusion-height": ["coalesce", ["get", "hauteur"], 6],
        "fill-extrusion-opacity": ["interpolate", ["linear"], ["zoom"], 14.5, 0, 15.5, 0.92],
        "fill-extrusion-vertical-gradient": true,
      },
    },
  ],
};

export type ViewMode = "plan" | "satellite";

/** Taille (en degrés) d'une case de chargement des parcelles RPG. */
export const CELL = 0.02;
/** Zoom à partir duquel les parcelles sont chargées et affichées. */
export const MIN_RPG_ZOOM = 13.6;
export const DEFAULT_PITCH = 0;
export const MAX_PITCH = 60;

/**
 * Recolle les morceaux d'une parcelle découpée par les tuiles (parcelles hors PAC)
 * pour obtenir un seul polygone propre, sans traits internes.
 */
export function mergeParts(f: RpgFeature): RpgFeature {
  if (f.geometry.type !== "MultiPolygon" || f.geometry.coordinates.length < 2) return f;
  try {
    const parts = f.geometry.coordinates.map(
      (c): Feature<Polygon> => ({ type: "Feature", geometry: { type: "Polygon", coordinates: c }, properties: {} }),
    );
    const merged = union(featureCollection<Polygon | MultiPolygon>(parts));
    return merged ? { ...f, geometry: merged.geometry } : f;
  } catch {
    return f;
  }
}

/** Applique un type de vue : fond et relief. */
export function applyMode(m: maplibregl.Map, mode: ViewMode) {
  m.setLayoutProperty("plan", "visibility", mode === "plan" ? "visible" : "none");
  m.setLayoutProperty("ortho", "visibility", mode === "plan" ? "none" : "visible");
  m.setLayoutProperty("hillshade", "visibility", mode === "plan" ? "none" : "visible");
}
