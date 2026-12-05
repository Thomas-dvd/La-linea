import { useEffect, useRef, useState, type CSSProperties } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Protocol } from "pmtiles";
import { Box, Check, Layers2, Loader2, Map as MapIcon, Maximize2, Minimize2, Orbit, Pause, Pencil, Satellite, X } from "lucide-react";
import {
  fetchRpgInBbox,
  RPG_GROUP_COLORS,
  RPG_LATEST,
  cropLabel,
  type RpgFeature,
} from "../lib/data/rpg";
import {
  complementFeature,
  RPGC_LABEL,
  RPGC_SOURCE_LAYER,
  RPGC_URL,
} from "../lib/data/rpgComplement";
import union from "@turf/union";
import { featureCollection } from "@turf/helpers";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import { areaHa, bboxOf, centroidOf, fmt } from "../lib/geo";

maplibregl.setWorkerUrl(`${import.meta.env.BASE_URL}maplibre-gl-worker.mjs`);

const pmtilesProtocol = new Protocol();
maplibregl.addProtocol("pmtiles", pmtilesProtocol.tile);

const WMTS = (layer: string, fmt: string, style = "normal") =>
  `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=${style}&TILEMATRIXSET=PM&FORMAT=${fmt}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;

const BASE_STYLE: StyleSpecification = {
  version: 8,
  glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
  sources: {
    ortho: {
      type: "raster",
      tiles: [WMTS("ORTHOIMAGERY.ORTHOPHOTOS", "image/jpeg")],
      tileSize: 256,
      maxzoom: 19,
      attribution: "© IGN — Géoplateforme",
    },
    plan: {
      type: "raster",
      tiles: [WMTS("GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2", "image/png")],
      tileSize: 256,
      maxzoom: 18,
      attribution: "© IGN — Plan IGN",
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

type ViewMode = "plan" | "satellite" | "3d";
const VIEW_LABELS: Record<ViewMode, string> = { plan: "Plan", satellite: "Satellite", "3d": "3D" };
const VIEW_ICONS = { plan: MapIcon, satellite: Satellite, "3d": Box } as const;
const PITCH_3D = 62;
const SKY = {
  "sky-color": "#a9c8e8",
  "horizon-color": "#eef3f6",
  "fog-color": "#f3efe6",
  "sky-horizon-blend": 0.6,
  "horizon-fog-blend": 0.7,
  "fog-ground-blend": 0.35,
  "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 10, 0.8, 16, 0.2],
};

/**
 * Recolle les morceaux d'une parcelle découpée par les tuiles (parcelles hors PAC)
 * pour obtenir un seul polygone propre, sans traits internes.
 */
function mergeParts(f: RpgFeature): RpgFeature {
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

/** Point d'étiquette : le centroïde s'il tombe dans la parcelle, sinon le centre de la plus grande partie. */
function labelPoint(g: RpgFeature["geometry"]): [number, number] {
  if (g.type === "Polygon") return centroidOf(g);
  const largest = [...g.coordinates].sort(
    (a, b) => areaHa({ type: "Polygon", coordinates: b }) - areaHa({ type: "Polygon", coordinates: a }),
  )[0];
  return centroidOf({ type: "Polygon", coordinates: largest });
}

/** Applique un type de vue : fond, relief, bâtiments et ciel. */
function applyMode(m: maplibregl.Map, mode: ViewMode) {
  m.setLayoutProperty("plan", "visibility", mode === "plan" ? "visible" : "none");
  m.setLayoutProperty("ortho", "visibility", mode === "plan" ? "none" : "visible");
  m.setLayoutProperty("hillshade", "visibility", mode === "plan" ? "none" : "visible");
  m.setLayoutProperty("buildings-3d", "visibility", mode === "3d" ? "visible" : "none");
  if (mode === "3d") {
    m.setTerrain({ source: "dem", exaggeration: 1.3 });
    try {
      m.setSky(SKY as never);
    } catch {
      /* ciel non pris en charge : sans incidence */
    }
  } else {
    m.setTerrain(null);
  }
}

const CELL = 0.02;
const MIN_RPG_ZOOM = 13.6;

export interface MapTarget {
  label: string;
  context: string;
  lon: number;
  lat: number;
  zoom?: number;
  hideMarker?: boolean;
}

interface SearchMapProps {
  target: MapTarget;
  selectedParcels: RpgFeature[];
  multiMode: boolean;
  onToggleMultiMode: () => void;
  onSelectParcel: (parcel: RpgFeature) => void;
  onCreateCustomParcel: (parcel: RpgFeature) => void;
  /** Plan de culture mixte à afficher en 3D sur la parcelle (hauteur réelle des plantes, exagérée) */
  strips?: GeoJSON.FeatureCollection | null;
}

export default function SearchMap({
  target,
  selectedParcels,
  multiMode,
  onToggleMultiMode,
  onSelectParcel,
  onCreateCustomParcel,
  strips,
}: SearchMapProps) {
  const slotRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const animTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const rpgFeatures = useRef(new Map<string, RpgFeature>());
  const loadedCells = useRef(new Set<string>());
  const onSelectRef = useRef(onSelectParcel);
  onSelectRef.current = onSelectParcel;

  const [mode, setMode] = useState<ViewMode>("3d");
  const modeRef = useRef<ViewMode>("3d");
  modeRef.current = mode;
  const [touring, setTouring] = useState(false);
  const tourRef = useRef<number | null>(null);
  const hadStripsRef = useRef(false);
  const selectedGeomRef = useRef<RpgFeature["geometry"] | null>(null);

  /** Cadre toute la parcelle sélectionnée à l'écran, en gardant l'inclinaison de la vue. */
  const fitSelection = (pitch?: number) => {
    const m = mapRef.current;
    const g = selectedGeomRef.current;
    if (!m || !g) return;
    const [w, so, e, n] = bboxOf(g);
    m.fitBounds(
      [
        [w, so],
        [e, n],
      ],
      { padding: 80, maxZoom: 17.5, pitch: pitch ?? m.getPitch(), bearing: m.getBearing(), duration: 800 },
    );
  };
  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(target.zoom ?? 14.5);
  const [loadingRpg, setLoadingRpg] = useState(0);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isDetached, setIsDetached] = useState(false);
  const [slotHeight, setSlotHeight] = useState<number | null>(null);
  const [cardStyle, setCardStyle] = useState<CSSProperties | undefined>(undefined);
  const initialTargetRef = useRef(true);

  const [drawMode, setDrawMode] = useState(false);
  const [draftPoints, setDraftPoints] = useState<[number, number][]>([]);
  const drawModeRef = useRef(false);
  drawModeRef.current = drawMode;

  useEffect(() => {
    if (!containerRef.current) return;

    const m = new maplibregl.Map({
      container: containerRef.current,
      style: BASE_STYLE,
      center: [target.lon, target.lat],
      zoom: target.zoom ?? 14.5,
      pitch: target.zoom && target.zoom < 10 ? 0 : PITCH_3D,
      maxPitch: 75,
      attributionControl: { compact: true },
    });

    m.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    m.addControl(
      new maplibregl.GeolocateControl({
        positionOptions: { enableHighAccuracy: true },
        fitBoundsOptions: { maxZoom: 16 },
      }),
      "top-right",
    );
    m.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");

    const marker = new maplibregl.Marker({ color: "#1f7a55" })
      .setLngLat([target.lon, target.lat])
      .addTo(m);
    if (target.hideMarker) {
      marker.getElement().style.display = "none";
    }

    mapRef.current = m;
    markerRef.current = marker;

    m.on("load", () => {
      applyMode(m, modeRef.current);

      // Remplissage par groupe de culture ; plus marqué au survol
      const hover: maplibregl.ExpressionSpecification = ["boolean", ["feature-state", "hover"], false];
      const fillOpacity: maplibregl.ExpressionSpecification = [
        "interpolate", ["linear"], ["zoom"],
        MIN_RPG_ZOOM, ["case", hover, 0.6, 0.3],
        17, ["case", hover, 0.65, 0.42],
      ];
      // Contours nets : liseré sombre sous un trait blanc, épaisseur selon le zoom
      const casingWidth: maplibregl.ExpressionSpecification = [
        "interpolate", ["linear"], ["zoom"], MIN_RPG_ZOOM, 2, 16, 3.2, 18, 4.5,
      ];
      const lineWidth: maplibregl.ExpressionSpecification = [
        "interpolate", ["linear"], ["zoom"],
        MIN_RPG_ZOOM, ["case", hover, 2, 0.8],
        16, ["case", hover, 3, 1.4],
        18, ["case", hover, 4, 2.2],
      ];

      // 1. Parcelles hors PAC en ligne (tuiles vectorielles PMTiles INRAE 2023)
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
          "fill-opacity": fillOpacity,
        },
      });
      m.addLayer({
        id: "rpgc-casing",
        type: "line",
        source: "rpgc",
        "source-layer": RPGC_SOURCE_LAYER,
        minzoom: MIN_RPG_ZOOM - 0.5,
        layout: { "line-join": "round" },
        paint: { "line-color": "#141715", "line-width": casingWidth, "line-opacity": 0.35 },
      });
      m.addLayer({
        id: "rpgc-line",
        type: "line",
        source: "rpgc",
        "source-layer": RPGC_SOURCE_LAYER,
        minzoom: MIN_RPG_ZOOM - 0.5,
        layout: { "line-join": "round" },
        paint: {
          "line-color": "#FFFFFF",
          "line-width": lineWidth,
          "line-opacity": 0.95,
          "line-dasharray": [2, 1.5],
        },
      });

      // 2. Parcelles RPG officiel IGN (en ligne) + complément local FlatGeobuf
      m.addSource("rpg", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
        promoteId: "id_parcel",
      });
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
          "fill-opacity": fillOpacity,
        },
      });
      m.addLayer({
        id: "rpg-casing",
        type: "line",
        source: "rpg",
        minzoom: MIN_RPG_ZOOM - 0.5,
        layout: { "line-join": "round" },
        paint: { "line-color": "#141715", "line-width": casingWidth, "line-opacity": 0.35 },
      });
      m.addLayer({
        id: "rpg-line",
        type: "line",
        source: "rpg",
        minzoom: MIN_RPG_ZOOM - 0.5,
        layout: { "line-join": "round" },
        paint: { "line-color": "#FFFFFF", "line-width": lineWidth, "line-opacity": 0.95 },
      });

      // 3. Parcelles sélectionnées : polygones remplis, contour épais et étiquette
      m.addSource("sel-rpg", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      m.addSource("sel-label", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      m.addLayer({
        id: "sel-rpg-fill",
        type: "fill",
        source: "sel-rpg",
        paint: { "fill-color": "#1DA57C", "fill-opacity": 0.38 },
      });
      m.addLayer({
        id: "sel-rpg-casing",
        type: "line",
        source: "sel-rpg",
        layout: { "line-join": "round" },
        paint: { "line-color": "#0b3d2a", "line-width": 7, "line-opacity": 0.55, "line-blur": 1 },
      });
      m.addLayer({
        id: "sel-rpg-line",
        type: "line",
        source: "sel-rpg",
        layout: { "line-join": "round" },
        paint: { "line-color": "#3ddc97", "line-width": 3.5 },
      });

      // 4. Plan de culture mixte (bandes ou mélange) en volume
      m.addSource("strips", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      m.addLayer({
        id: "strips-3d",
        type: "fill-extrusion",
        source: "strips",
        paint: {
          "fill-extrusion-color": ["get", "color"],
          "fill-extrusion-height": ["*", ["get", "heightM"], 4],
          "fill-extrusion-opacity": 0.92,
        },
      });

      // Étiquette au-dessus des volumes
      m.addLayer({
        id: "sel-label",
        type: "symbol",
        source: "sel-label",
        layout: {
          "text-field": ["get", "label"],
          "text-font": ["Noto Sans Regular"],
          "text-size": 13,
          "text-allow-overlap": true,
          "text-ignore-placement": true,
          "text-max-width": 14,
        },
        paint: {
          "text-color": "#141715",
          "text-halo-color": "#ffffff",
          "text-halo-width": 2,
        },
      });

      // 4. Tracé manuel d'une parcelle personnalisée
      m.addSource("draft", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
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

      setReady(true);
    });

    const hoverTargets = [
      { layer: "rpg-fill", sourceTarget: { source: "rpg" } },
      { layer: "rpgc-fill", sourceTarget: { source: "rpgc", sourceLayer: RPGC_SOURCE_LAYER } },
    ];
    for (const { layer, sourceTarget } of hoverTargets) {
      let hovered: string | number | null = null;
      m.on("mousemove", layer, (e) => {
        if (drawModeRef.current) return;
        m.getCanvas().style.cursor = "pointer";
        const id = e.features?.[0]?.id;
        if (hovered != null) m.setFeatureState({ ...sourceTarget, id: hovered }, { hover: false });
        hovered = id ?? null;
        if (hovered != null) m.setFeatureState({ ...sourceTarget, id: hovered }, { hover: true });
      });
      m.on("mouseleave", layer, () => {
        if (!drawModeRef.current) m.getCanvas().style.cursor = "";
        if (hovered != null) m.setFeatureState({ ...sourceTarget, id: hovered }, { hover: false });
        hovered = null;
      });
    }

    // L'affichage de la sélection suit la liste selectedParcels (voir plus bas)
    const selectParcel = (f: RpgFeature) => onSelectRef.current(mergeParts(f));

    m.on("click", (e) => {
      if (drawModeRef.current) {
        const pt: [number, number] = [e.lngLat.lng, e.lngLat.lat];
        setDraftPoints((prev) => [...prev, pt]);
        return;
      }
      const rpg = m.getLayer("rpg-fill")
        ? m.queryRenderedFeatures(e.point, { layers: ["rpg-fill"] })
        : [];
      if (rpg.length) {
        const f = rpgFeatures.current.get(String(rpg[0].properties.id_parcel));
        if (f) {
          selectParcel(f);
          return;
        }
      }
      const comp = m.getLayer("rpgc-fill")
        ? m.queryRenderedFeatures(e.point, { layers: ["rpgc-fill"] })
        : [];
      if (comp.length) {
        const id = comp[0].properties.id;
        const pieces = m.querySourceFeatures("rpgc", {
          sourceLayer: RPGC_SOURCE_LAYER,
          filter: ["==", ["get", "id"], id],
        });
        const f = complementFeature(pieces.length ? pieces : comp);
        if (f) {
          selectParcel(f);
          return;
        }
      }
    });

    const onMove = () => setZoom(m.getZoom());
    m.on("move", onMove);

    const stopTour = () => {
      if (tourRef.current != null) cancelAnimationFrame(tourRef.current);
      tourRef.current = null;
      setTouring(false);
    };
    m.on("mousedown", stopTour);
    m.on("touchstart", stopTour);
    m.on("wheel", stopTour);

    const ro = new ResizeObserver(() => {
      m.resize();
    });
    ro.observe(containerRef.current);

    return () => {
      stopTour();
      ro.disconnect();
      m.off("move", onMove);
      marker.remove();
      m.remove();
      mapRef.current = null;
      markerRef.current = null;
      setReady(false);
    };
    // Initialisation unique au montage ; les déplacements suivants passent par flyTo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;

    const loadRpg = () => {
      if (m.getZoom() < MIN_RPG_ZOOM) return;
      const b = m.getBounds();
      const x0 = Math.floor(b.getWest() / CELL);
      const x1 = Math.floor(b.getEast() / CELL);
      const y0 = Math.floor(b.getSouth() / CELL);
      const y1 = Math.floor(b.getNorth() / CELL);

      const cells: [number, number][] = [];
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
          const key = `${x}:${y}`;
          if (!loadedCells.current.has(key)) {
            loadedCells.current.add(key);
            cells.push([x, y]);
          }
        }
      }
      if (!cells.length) return;

      setLoadingRpg((n) => n + cells.length);
      for (const [x, y] of cells) {
        const bbox: [number, number, number, number] = [
          x * CELL,
          y * CELL,
          (x + 1) * CELL,
          (y + 1) * CELL,
        ];
        fetchRpgInBbox(bbox, RPG_LATEST)
          .then((features) => {
            for (const f of features) {
              if (f.properties?.id_parcel) {
                rpgFeatures.current.set(String(f.properties.id_parcel), f);
              }
            }
            const src = mapRef.current?.getSource("rpg") as GeoJSONSource | undefined;
            src?.setData({
              type: "FeatureCollection",
              features: Array.from(rpgFeatures.current.values()),
            });
          })
          .catch(() => {
            loadedCells.current.delete(`${x}:${y}`);
          })
          .finally(() => {
            setLoadingRpg((n) => Math.max(0, n - 1));
          });
      }
    };

    loadRpg();
    m.on("moveend", loadRpg);
    return () => {
      m.off("moveend", loadRpg);
    };
  }, [ready]);

  useEffect(() => {
    if (initialTargetRef.current) {
      initialTargetRef.current = false;
      return;
    }
    const m = mapRef.current;
    const marker = markerRef.current;
    if (!m || !marker) return;

    marker.setLngLat([target.lon, target.lat]);
    marker.getElement().style.display = target.hideMarker ? "none" : "";
    m.flyTo({
      center: [target.lon, target.lat],
      zoom: target.zoom ?? 14.5,
      pitch: modeRef.current === "3d" && (target.zoom ?? 14.5) >= 10 ? PITCH_3D : 0,
      duration: 900,
      essential: true,
    });
  }, [target.lon, target.lat, target.zoom, target.hideMarker]);

  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    const has = !!strips?.features.length;
    (m.getSource("strips") as GeoJSONSource).setData(strips ?? { type: "FeatureCollection", features: [] });
    m.setLayoutProperty("sel-rpg-fill", "visibility", has ? "none" : "visible");
    // Premier affichage d'un plan : passage en 3D inclinée pour voir les volumes
    if (has && !hadStripsRef.current) {
      if (modeRef.current !== "3d") {
        applyMode(m, "3d");
        setMode("3d");
      }
      if (selectedGeomRef.current) fitSelection(PITCH_3D);
      else m.easeTo({ pitch: PITCH_3D, zoom: Math.max(m.getZoom(), 15.5), duration: 900 });
    }
    hadStripsRef.current = has;
  }, [strips, ready]);

  const changeMode = (next: ViewMode) => {
    const m = mapRef.current;
    if (!m || next === mode) return;
    applyMode(m, next);
    m.easeTo({
      pitch: next === "3d" ? PITCH_3D : 0,
      bearing: next === "3d" ? m.getBearing() : 0,
      duration: 900,
    });
    setMode(next);
  };

  const toggleTour = () => {
    const m = mapRef.current;
    if (!m) return;
    if (touring) {
      if (tourRef.current != null) cancelAnimationFrame(tourRef.current);
      tourRef.current = null;
      setTouring(false);
      return;
    }
    if (mode !== "3d") changeMode("3d");
    let last = performance.now();
    const step = (t: number) => {
      m.setBearing(m.getBearing() + ((t - last) / 1000) * 9);
      last = t;
      tourRef.current = requestAnimationFrame(step);
    };
    m.easeTo({ pitch: 65, duration: 600 });
    tourRef.current = requestAnimationFrame(step);
    setTouring(true);
  };

  // Synchroniser le contour des parcelles sélectionnées (simple ou multi-parcelles)
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    const src = m.getSource("sel-rpg") as GeoJSONSource | undefined;
    if (!src) return;
    src.setData({
      type: "FeatureCollection",
      features: selectedParcels,
    });
    (m.getSource("sel-label") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: selectedParcels.map((p) => {
        const ha = p.properties.surf_parc > 0 ? p.properties.surf_parc : areaHa(p.geometry);
        return {
          type: "Feature" as const,
          geometry: { type: "Point" as const, coordinates: labelPoint(p.geometry) },
          properties: { label: `${cropLabel(p.properties.code_cultu)}\n${fmt(ha, 2)} ha` },
        };
      }),
    });
    // Cadrage sur l'ensemble de la sélection
    if (!selectedParcels.length) {
      selectedGeomRef.current = null;
      return;
    }
    selectedGeomRef.current = {
      type: "MultiPolygon",
      coordinates: selectedParcels.flatMap((p) =>
        p.geometry.type === "Polygon" ? [p.geometry.coordinates] : p.geometry.coordinates,
      ),
    };
    fitSelection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedParcels, ready]);

  // Synchroniser le tracé en cours + curseur croix
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    m.getCanvas().style.cursor = drawMode ? "crosshair" : "";
    const src = m.getSource("draft") as GeoJSONSource | undefined;
    if (!src) return;

    const features: GeoJSON.Feature[] = draftPoints.map((pt) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: pt },
      properties: {},
    }));
    if (draftPoints.length >= 2 && draftPoints.length < 3) {
      features.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: draftPoints },
        properties: {},
      });
    } else if (draftPoints.length >= 3) {
      features.push({
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [[...draftPoints, draftPoints[0]]] },
        properties: {},
      });
    }
    src.setData({ type: "FeatureCollection", features });
  }, [drawMode, draftPoints, ready]);

  const validateDraft = () => {
    if (draftPoints.length < 3) return;
    const geometry: GeoJSON.Polygon = {
      type: "Polygon",
      coordinates: [[...draftPoints, draftPoints[0]]],
    };
    const ha = Math.round(areaHa(geometry) * 100) / 100;
    const customFeature: RpgFeature = {
      type: "Feature",
      geometry,
      properties: {
        id_parcel: `CUSTOM_${Date.now().toString().slice(-5)}`,
        surf_parc: ha,
        code_cultu: "Parcelle tracée",
        code_group: "",
        source: "Tracé manuel",
      },
    };
    setDrawMode(false);
    setDraftPoints([]);
    onCreateCustomParcel(customFeature);
  };

  const cancelDraft = () => {
    setDrawMode(false);
    setDraftPoints([]);
  };

  const clearAnim = () => {
    if (animTimerRef.current !== null) {
      window.clearTimeout(animTimerRef.current);
      animTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  const expandMap = () => {
    const el = cardRef.current;
    if (!el) return;
    clearAnim();

    const rect = el.getBoundingClientRect();
    setSlotHeight(rect.height);
    setIsDetached(true);
    setIsExpanded(true);
    setCardStyle({
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
      borderRadius: 20,
      transition: "none",
    });

    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = window.requestAnimationFrame(() => {
        setCardStyle({
          top: 0,
          left: 0,
          width: "100vw",
          height: "100vh",
          borderRadius: 0,
        });
        animTimerRef.current = window.setTimeout(() => {
          mapRef.current?.resize();
          fitSelection();
        }, 350);
      });
    });
  };

  const collapseMap = () => {
    const slot = slotRef.current;
    clearAnim();
    setIsExpanded(false);

    if (!slot) {
      setIsDetached(false);
      setSlotHeight(null);
      setCardStyle(undefined);
      return;
    }

    const rect = slot.getBoundingClientRect();
    setCardStyle({
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
      borderRadius: 20,
    });

    animTimerRef.current = window.setTimeout(() => {
      setIsDetached(false);
      setSlotHeight(null);
      setCardStyle(undefined);
      window.requestAnimationFrame(() => {
        mapRef.current?.resize();
        fitSelection();
      });
    }, 350);
  };

  const toggleExpand = () => {
    if (isExpanded) {
      collapseMap();
    } else {
      expandMap();
    }
  };

  useEffect(() => {
    if (!isExpanded) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") collapseMap();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isExpanded]);

  useEffect(() => clearAnim, []);

  return (
    <div
      ref={slotRef}
      className="map-slot"
      style={slotHeight !== null ? { height: slotHeight } : undefined}
    >
      <div
        ref={cardRef}
        className={`map-card${isDetached ? " is-detached" : ""}${isExpanded ? " is-expanded" : ""}`}
        style={cardStyle}
      >
        <div className="map-body">
          <div ref={containerRef} className="map-canvas" />
          <div className="map-float-left">
            <div className="map-float-seg" role="radiogroup" aria-label="Type de vue">
              {(Object.keys(VIEW_LABELS) as ViewMode[]).map((v) => {
                const Icon = VIEW_ICONS[v];
                return (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={mode === v}
                    className={mode === v ? "active" : ""}
                    onClick={() => changeMode(v)}
                    title={VIEW_LABELS[v]}
                  >
                    <Icon size={14} />
                    <span>{VIEW_LABELS[v]}</span>
                  </button>
                );
              })}
            </div>
            {zoom >= 12 && (
              <button
                type="button"
                className={`map-float-btn${touring ? " is-on" : ""}`}
                onClick={toggleTour}
                title={touring ? "Arrêter la rotation" : "Tourner autour du centre de la carte"}
              >
                {touring ? <Pause size={14} /> : <Orbit size={14} />}
                <span>{touring ? "Arrêter" : "Visite 3D"}</span>
              </button>
            )}
            <button
              type="button"
              className={`map-float-btn ${drawMode ? "is-active" : ""}`}
              onClick={() => {
                if (drawMode) cancelDraft();
                else {
                  setDraftPoints([]);
                  setDrawMode(true);
                }
              }}
              title="Tracer une parcelle manuellement"
              aria-pressed={drawMode}
            >
              <Pencil size={14} />
              <span>Tracer</span>
            </button>
            <button
              type="button"
              className={`map-float-btn ${multiMode ? "is-active" : ""}`}
              onClick={onToggleMultiMode}
              title="Sélectionner plusieurs parcelles (îlot / exploitation)"
              aria-pressed={multiMode}
            >
              <Layers2 size={14} />
              <span>
                Multi{selectedParcels.length > 1 ? ` (${selectedParcels.length})` : ""}
              </span>
            </button>
            <button
              type="button"
              className="map-float-btn"
              onClick={toggleExpand}
              title={isExpanded ? "Réduire la carte" : "Agrandir la carte"}
              aria-label={isExpanded ? "Réduire la carte" : "Agrandir la carte"}
              aria-pressed={isExpanded}
            >
              {isExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              <span>{isExpanded ? "Réduire" : "Plein écran"}</span>
            </button>
            {drawMode && (
              <>
                <span className="map-float-badge">
                  Cliquez sur la carte ({draftPoints.length} pt{draftPoints.length > 1 ? "s" : ""})
                </span>
                {draftPoints.length >= 3 && (
                  <button
                    type="button"
                    className="map-float-btn is-confirm"
                    onClick={validateDraft}
                  >
                    <Check size={14} />
                    <span>Valider</span>
                  </button>
                )}
                <button
                  type="button"
                  className="map-float-btn"
                  onClick={cancelDraft}
                  title="Annuler le tracé"
                >
                  <X size={14} />
                  <span>Annuler</span>
                </button>
              </>
            )}
            {loadingRpg > 0 && (
              <span className="map-float-badge">
                <Loader2 size={13} className="spin" />
                Parcelles…
              </span>
            )}
            {zoom < MIN_RPG_ZOOM && (
              <span className="map-float-badge">Zoomez pour les parcelles</span>
            )}
          </div>
          {mode === "3d" && zoom >= 13 && !touring && (
            <div className="map-float-help">Clic droit et glisser pour pivoter · molette pour zoomer</div>
          )}
        </div>
      </div>
    </div>
  );
}
