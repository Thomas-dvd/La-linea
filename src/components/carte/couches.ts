/**
 * Sources et couches de parcelles ajoutées au chargement de la carte : hors PAC (INRAE), RPG IGN,
 * parcelles enregistrées, sélection et tracé manuel. L'ordre d'ajout fixe l'ordre d'affichage.
 */
import type * as maplibregl from "maplibre-gl";
import { RPG_GROUP_COLORS } from "../../lib/data/rpg";
import { RPGC_LABEL, RPGC_SOURCE_LAYER, RPGC_URL } from "../../lib/data/rpgComplement";
import { MIN_RPG_ZOOM } from "./style";

type Expr = maplibregl.ExpressionSpecification;

/** Collection GeoJSON vide, point de départ des sources alimentées plus tard. */
const vide = (): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features: [] });

// Remplissage léger par groupe de culture ; un peu plus marqué au survol
const HOVER: Expr = ["boolean", ["feature-state", "hover"], false];
const FILL_OPACITY: Expr = [
  "interpolate", ["linear"], ["zoom"],
  MIN_RPG_ZOOM, ["case", HOVER, 0.32, 0.14],
  17, ["case", HOVER, 0.38, 0.2],
];
// Contours noirs nets, épaisseur selon le zoom
const LINE_WIDTH: Expr = [
  "interpolate", ["linear"], ["zoom"],
  MIN_RPG_ZOOM, ["case", HOVER, 2.2, 1.1],
  16, ["case", HOVER, 3, 1.6],
  18, ["case", HOVER, 3.8, 2.2],
];

/** 1. Parcelles hors PAC en ligne (tuiles vectorielles PMTiles INRAE 2023). */
function ajouterHorsPac(m: maplibregl.Map) {
  m.addSource("rpgc", {
    type: "vector",
    url: `pmtiles://${RPGC_URL}`,
    promoteId: { [RPGC_SOURCE_LAYER]: "id" },
    attribution: `${RPGC_LABEL} © INRAE`,
  });
  m.addLayer({
    id: "rpgc-fill",
    type: "fill",
    source: "rpgc",
    "source-layer": RPGC_SOURCE_LAYER,
    minzoom: MIN_RPG_ZOOM - 0.5,
    paint: {
      "fill-color": [
        "coalesce",
        ["get", ["to-string", ["get", "grp"]], ["literal", RPG_GROUP_COLORS]],
        "#adb5bd",
      ],
      "fill-opacity": FILL_OPACITY,
    },
  });
  m.addLayer({
    id: "rpgc-line",
    type: "line",
    source: "rpgc",
    "source-layer": RPGC_SOURCE_LAYER,
    minzoom: MIN_RPG_ZOOM - 0.5,
    layout: { "line-join": "round" },
    paint: {
      "line-color": "#111111",
      "line-width": LINE_WIDTH,
      "line-opacity": 0.9,
      "line-dasharray": [2, 1.5],
    },
  });
}

/** 2. Parcelles RPG officiel IGN (en ligne) + complément local FlatGeobuf. */
function ajouterRpg(m: maplibregl.Map) {
  m.addSource("rpg", { type: "geojson", data: vide(), promoteId: "id_parcel" });
  m.addLayer({
    id: "rpg-fill",
    type: "fill",
    source: "rpg",
    minzoom: MIN_RPG_ZOOM - 0.5,
    paint: {
      "fill-color": [
        "coalesce",
        ["get", ["get", "code_group"], ["literal", RPG_GROUP_COLORS]],
        "#adb5bd",
      ],
      "fill-opacity": FILL_OPACITY,
    },
  });
  m.addLayer({
    id: "rpg-line",
    type: "line",
    source: "rpg",
    minzoom: MIN_RPG_ZOOM - 0.5,
    layout: { "line-join": "round" },
    paint: { "line-color": "#111111", "line-width": LINE_WIDTH, "line-opacity": 0.9 },
  });
}

/** Teintes d'un groupe de parcelles mises en avant (contour, liseré sombre, volume). */
interface Teinte {
  couleur: string;
  lisere: string;
  opaciteLisere: number;
  hauteur: number;
  opaciteVolume: number;
}

/**
 * Relief 3D d'un groupe de parcelles mises en avant : liseré flou, contour épais puis volume
 * surélevé, dans cet ordre, avec les identifiants `<source>-casing`, `-line` et `-extrusion`.
 */
function ajouterMiseEnAvant(m: maplibregl.Map, source: string, t: Teinte) {
  m.addSource(source, { type: "geojson", data: vide() });
  m.addLayer({
    id: `${source}-casing`,
    type: "line",
    source,
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": t.lisere, "line-width": 8.5, "line-opacity": t.opaciteLisere, "line-blur": 1.2 },
  });
  m.addLayer({
    id: `${source}-line`,
    type: "line",
    source,
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": t.couleur, "line-width": 4.8 },
  });
  m.addLayer({
    id: `${source}-extrusion`,
    type: "fill-extrusion",
    source,
    paint: {
      "fill-extrusion-color": t.couleur,
      "fill-extrusion-height": t.hauteur,
      "fill-extrusion-base": 0,
      "fill-extrusion-opacity": t.opaciteVolume,
      "fill-extrusion-vertical-gradient": true,
    },
  });
}

/** 4. Tracé manuel d'une parcelle personnalisée : surface, contour pointillé et sommets. */
function ajouterTrace(m: maplibregl.Map) {
  m.addSource("draft", { type: "geojson", data: vide() });
  m.addLayer({
    id: "draft-fill",
    type: "fill",
    source: "draft",
    filter: ["==", ["geometry-type"], "Polygon"],
    paint: { "fill-color": "#1DA57C", "fill-opacity": 0.28 },
  });
  m.addLayer({
    id: "draft-line",
    type: "line",
    source: "draft",
    paint: { "line-color": "#1DA57C", "line-width": 2.5, "line-dasharray": [2, 1] },
  });
  m.addLayer({
    id: "draft-pts",
    type: "circle",
    source: "draft",
    filter: ["==", ["geometry-type"], "Point"],
    paint: {
      "circle-radius": 5,
      "circle-color": "#ffffff",
      "circle-stroke-color": "#1DA57C",
      "circle-stroke-width": 2,
    },
  });
}

/** Ajoute toutes les sources et couches de parcelles, dans l'ordre d'affichage voulu. */
export function ajouterCouchesParcelles(m: maplibregl.Map) {
  ajouterHorsPac(m);
  ajouterRpg(m);
  // 2b. Parcelles enregistrées : contour bleu clair épais + volume surélevé
  ajouterMiseEnAvant(m, "saved-rpg", {
    couleur: "#38bdf8",
    lisere: "#0c4a6e",
    opaciteLisere: 0.5,
    hauteur: 12,
    opaciteVolume: 0.4,
  });
  // 3. Parcelles sélectionnées : contour doré épais + volume surélevé en 3D
  ajouterMiseEnAvant(m, "sel-rpg", {
    couleur: "#eab308",
    lisere: "#6b4a06",
    opaciteLisere: 0.55,
    hauteur: 14,
    opaciteVolume: 0.45,
  });
  ajouterTrace(m);
}
