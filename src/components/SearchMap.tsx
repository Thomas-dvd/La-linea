/**
 * Carte MapLibre : fonds IGN, parcelles RPG (IGN) et hors PAC (INRAE) chargées par cases selon la vue,
 * sélection au clic, tracé manuel d'une parcelle et plein écran.
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Protocol } from "pmtiles";
import { Check, Loader2, Map as MapIcon, Maximize2, Minimize2, Pencil, Satellite, X } from "lucide-react";
import {
  fetchRpgInBbox,
  RPG_GROUP_COLORS,
  RPG_LATEST,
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
import { areaHa, bboxOf } from "../lib/geo";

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

type ViewMode = "plan" | "satellite";
const VIEW_LABELS: Record<ViewMode, string> = { plan: "Plan", satellite: "Satellite" };
const VIEW_ICONS = { plan: MapIcon, satellite: Satellite } as const;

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

/** Applique un type de vue : fond et relief. */
function applyMode(m: maplibregl.Map, mode: ViewMode) {
  m.setLayoutProperty("plan", "visibility", mode === "plan" ? "visible" : "none");
  m.setLayoutProperty("ortho", "visibility", mode === "plan" ? "none" : "visible");
  m.setLayoutProperty("hillshade", "visibility", mode === "plan" ? "none" : "visible");
}

const CELL = 0.02;
const MIN_RPG_ZOOM = 13.6;
const DEFAULT_PITCH = 0;
const MAX_PITCH = 60;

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
  savedParcels?: RpgFeature[];
  onSelectParcel: (parcel: RpgFeature) => void;
  onCreateCustomParcel: (parcel: RpgFeature) => void;
  /** Incrémenté depuis l'extérieur (accueil) pour ouvrir le mode tracé */
  drawRequest?: number;
  /** Largeur (px) cachée à droite par un panneau posé sur la carte (V6) : le cadrage l'évite */
  masqueDroite?: number;
}

export default function SearchMap({
  target,
  selectedParcels,
  savedParcels = [],
  onSelectParcel,
  onCreateCustomParcel,
  drawRequest = 0,
  masqueDroite = 0,
}: SearchMapProps) {
  const masqueRef = useRef(masqueDroite);
  masqueRef.current = masqueDroite;
  const marges = (base: number) => ({ top: base, bottom: base, left: base, right: base + masqueRef.current });
  const slotRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const animTimerRef = useRef<number | null>(null);
  const orbitTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const rpgFeatures = useRef(new Map<string, RpgFeature>());
  const loadedCells = useRef(new Set<string>());
  const onSelectRef = useRef(onSelectParcel);
  onSelectRef.current = onSelectParcel;

  const [mode, setMode] = useState<ViewMode>("satellite");
  const modeRef = useRef<ViewMode>("satellite");
  modeRef.current = mode;
  const selectedGeomRef = useRef<RpgFeature["geometry"] | null>(null);

  const orbitApresVolRef = useRef<(() => void) | null>(null);
  const clearOrbit = () => {
    if (orbitTimerRef.current !== null) {
      window.clearTimeout(orbitTimerRef.current);
      orbitTimerRef.current = null;
    }
    if (orbitApresVolRef.current) {
      mapRef.current?.off("moveend", orbitApresVolRef.current);
      orbitApresVolRef.current = null;
    }
  };

  /** Petite rotation douce de la caméra autour de la parcelle / de l'adresse sur ~2,6 s. */
  const scheduleGentleOrbit = (delayMs: number) => {
    clearOrbit();
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    orbitTimerRef.current = window.setTimeout(() => {
      orbitTimerRef.current = null;
      const m = mapRef.current;
      if (!m) return;
      m.easeTo({
        bearing: m.getBearing() + 18,
        pitch: Math.min(MAX_PITCH, Math.max(m.getPitch(), 30)),
        duration: 2600,
        easing: (t) => 1 - Math.pow(1 - t, 3),
      });
    }, delayMs);
  };

  /**
   * Rotation lancée à la fin du vol (et non après un délai fixe) : sur un appareil lent ou un onglet en
   * arrière-plan, le vol durait plus que le délai et la rotation l'interrompait à mi-chemin, carte dézoomée.
   * Un geste de l'utilisateur (clearOrbit) annule la rotation prévue.
   */
  const orbitApresVol = () => {
    const m = mapRef.current;
    if (!m) return;
    const h = () => {
      orbitApresVolRef.current = null;
      scheduleGentleOrbit(20);
    };
    orbitApresVolRef.current = h;
    m.once("moveend", h);
  };

  /** Cadre et centre la parcelle sélectionnée à l'écran, en conservant l'inclinaison. */
  const fitSelection = (pitch?: number, withOrbit = false) => {
    const m = mapRef.current;
    const g = selectedGeomRef.current;
    if (!m || !g) return;
    clearOrbit();
    const [w, so, e, n] = bboxOf(g);
    m.fitBounds(
      [
        [w, so],
        [e, n],
      ],
      {
        padding: marges(80),
        maxZoom: 17.5,
        pitch: Math.min(MAX_PITCH, pitch ?? m.getPitch()),
        bearing: m.getBearing(),
        duration: 800,
      },
    );
    if (withOrbit) orbitApresVol();
  };
  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(target.zoom ?? 14.5);
  const [loadingRpg, setLoadingRpg] = useState(0);
  // Service des parcelles (API Carto IGN) en panne : on le dit au lieu d'une carte sans parcelles cliquables
  const [rpgErreur, setRpgErreur] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isDetached, setIsDetached] = useState(false);
  const [slotHeight, setSlotHeight] = useState<number | null>(null);
  const [cardStyle, setCardStyle] = useState<CSSProperties | undefined>(undefined);
  const lastTargetKeyRef = useRef(
    `${target.lon}:${target.lat}:${target.zoom ?? ""}:${target.hideMarker ?? ""}`,
  );
  const lastSelectionKeyRef = useRef(
    selectedParcels.map((p) => String(p.properties.id_parcel)).join(","),
  );

  const [drawMode, setDrawMode] = useState(false);
  const [draftPoints, setDraftPoints] = useState<[number, number][]>([]);
  const drawModeRef = useRef(false);
  drawModeRef.current = drawMode;

  useEffect(() => {
    if (drawRequest > 0) {
      setDraftPoints([]);
      setDrawMode(true);
    }
  }, [drawRequest]);

  useEffect(() => {
    if (!containerRef.current) return;

    const m = new maplibregl.Map({
      container: containerRef.current,
      style: BASE_STYLE,
      center: [target.lon, target.lat],
      zoom: target.zoom ?? 14.5,
      pitch: DEFAULT_PITCH,
      maxPitch: MAX_PITCH,
      attributionControl: { compact: true },
    });

    m.addControl(new maplibregl.NavigationControl({ showCompass: true }), "top-right");
    m.addControl(
      new maplibregl.GeolocateControl({
        positionOptions: { enableHighAccuracy: true },
        fitBoundsOptions: { maxZoom: 16 },
      }),
      "top-right",
    );

    const marker = new maplibregl.Marker({ color: "#365b43" })
      .setLngLat([target.lon, target.lat])
      .addTo(m);
    if (target.hideMarker) {
      marker.getElement().style.display = "none";
    }

    mapRef.current = m;
    markerRef.current = marker;

    m.on("load", () => {
      applyMode(m, modeRef.current);

      // Remplissage léger par groupe de culture ; un peu plus marqué au survol
      const hover: maplibregl.ExpressionSpecification = ["boolean", ["feature-state", "hover"], false];
      const fillOpacity: maplibregl.ExpressionSpecification = [
        "interpolate", ["linear"], ["zoom"],
        MIN_RPG_ZOOM, ["case", hover, 0.32, 0.14],
        17, ["case", hover, 0.38, 0.2],
      ];
      // Contours noirs nets, épaisseur selon le zoom
      const lineWidth: maplibregl.ExpressionSpecification = [
        "interpolate", ["linear"], ["zoom"],
        MIN_RPG_ZOOM, ["case", hover, 2.2, 1.1],
        16, ["case", hover, 3, 1.6],
        18, ["case", hover, 3.8, 2.2],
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
        id: "rpgc-line",
        type: "line",
        source: "rpgc",
        "source-layer": RPGC_SOURCE_LAYER,
        minzoom: MIN_RPG_ZOOM - 0.5,
        layout: { "line-join": "round" },
        paint: {
          "line-color": "#111111",
          "line-width": lineWidth,
          "line-opacity": 0.9,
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
        id: "rpg-line",
        type: "line",
        source: "rpg",
        minzoom: MIN_RPG_ZOOM - 0.5,
        layout: { "line-join": "round" },
        paint: { "line-color": "#111111", "line-width": lineWidth, "line-opacity": 0.9 },
      });

      // 2b. Parcelles enregistrées : contour bleu clair épais + volume surélevé
      m.addSource("saved-rpg", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      m.addLayer({
        id: "saved-rpg-casing",
        type: "line",
        source: "saved-rpg",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": "#0c4a6e", "line-width": 8.5, "line-opacity": 0.5, "line-blur": 1.2 },
      });
      m.addLayer({
        id: "saved-rpg-line",
        type: "line",
        source: "saved-rpg",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": "#38bdf8", "line-width": 4.8 },
      });
      m.addLayer({
        id: "saved-rpg-extrusion",
        type: "fill-extrusion",
        source: "saved-rpg",
        paint: {
          "fill-extrusion-color": "#38bdf8",
          "fill-extrusion-height": 12,
          "fill-extrusion-base": 0,
          "fill-extrusion-opacity": 0.4,
          "fill-extrusion-vertical-gradient": true,
        },
      });

      // 3. Parcelles sélectionnées : contour doré épais + volume surélevé en 3D
      m.addSource("sel-rpg", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      m.addLayer({
        id: "sel-rpg-casing",
        type: "line",
        source: "sel-rpg",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": "#6b4a06", "line-width": 8.5, "line-opacity": 0.55, "line-blur": 1.2 },
      });
      m.addLayer({
        id: "sel-rpg-line",
        type: "line",
        source: "sel-rpg",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": "#eab308", "line-width": 4.8 },
      });
      m.addLayer({
        id: "sel-rpg-extrusion",
        type: "fill-extrusion",
        source: "sel-rpg",
        paint: {
          "fill-extrusion-color": "#eab308",
          "fill-extrusion-height": 14,
          "fill-extrusion-base": 0,
          "fill-extrusion-opacity": 0.45,
          "fill-extrusion-vertical-gradient": true,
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
    m.on("mousedown", clearOrbit);
    m.on("touchstart", clearOrbit);
    m.on("wheel", clearOrbit);

    const ro = new ResizeObserver(() => {
      m.resize();
    });
    ro.observe(containerRef.current);

    return () => {
      clearOrbit();
      ro.disconnect();
      m.off("move", onMove);
      m.off("mousedown", clearOrbit);
      m.off("touchstart", clearOrbit);
      m.off("wheel", clearOrbit);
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
            setRpgErreur(false);
            for (const f of features) {
              if (f.properties?.id_parcel) {
                rpgFeatures.current.set(String(f.properties.id_parcel), f);
              }
            }
            const src = mapRef.current?.getSource("rpg") as GeoJSONSource | undefined;
            void src?.setData({
              type: "FeatureCollection",
              features: Array.from(rpgFeatures.current.values()),
            });
          })
          .catch(() => {
            // La case sera redemandée au prochain déplacement de la carte
            loadedCells.current.delete(`${x}:${y}`);
            setRpgErreur(true);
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
    const key = `${target.lon}:${target.lat}:${target.zoom ?? ""}:${target.hideMarker ?? ""}`;
    if (key === lastTargetKeyRef.current) return;
    lastTargetKeyRef.current = key;
    const m = mapRef.current;
    const marker = markerRef.current;
    if (!m || !marker) return;

    marker.setLngLat([target.lon, target.lat]);
    marker.getElement().style.display = target.hideMarker ? "none" : "";
    clearOrbit();
    m.flyTo({
      center: [target.lon, target.lat],
      zoom: target.zoom ?? 14.5,
      pitch: DEFAULT_PITCH,
      padding: marges(0),
      duration: 900,
      essential: true,
    });
    orbitApresVol();
  }, [target.lon, target.lat, target.zoom, target.hideMarker]);

  const changeMode = (next: ViewMode) => {
    const m = mapRef.current;
    if (!m || next === mode) return;
    // Avant le chargement du style, setLayoutProperty lève une erreur : le mode sera appliqué au « load »
    if (ready) applyMode(m, next);
    setMode(next);
  };

  // Synchroniser le contour des parcelles sélectionnées (simple ou multi-parcelles)
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    const src = m.getSource("sel-rpg") as GeoJSONSource | undefined;
    if (!src) return;
    void src.setData({
      type: "FeatureCollection",
      features: selectedParcels,
    });
    // Cadrage sur l'ensemble de la sélection
    if (!selectedParcels.length) {
      selectedGeomRef.current = null;
      lastSelectionKeyRef.current = "";
      return;
    }
    const selKey = selectedParcels.map((p) => String(p.properties.id_parcel)).join(",");
    const changedSinceLoad = selKey !== lastSelectionKeyRef.current;
    lastSelectionKeyRef.current = selKey;

    selectedGeomRef.current = {
      type: "MultiPolygon",
      coordinates: selectedParcels.flatMap((p) =>
        p.geometry.type === "Polygon" ? [p.geometry.coordinates] : p.geometry.coordinates,
      ),
    };
    fitSelection(undefined, changedSinceLoad);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedParcels, ready]);

  // Synchroniser les parcelles enregistrées en bleu clair (hors celles déjà sélectionnées en doré)
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    const src = m.getSource("saved-rpg") as GeoJSONSource | undefined;
    if (!src) return;
    const selectedIds = new Set(selectedParcels.map((p) => String(p.properties.id_parcel)));
    void src.setData({
      type: "FeatureCollection",
      features: savedParcels.filter((p) => !selectedIds.has(String(p.properties.id_parcel))),
    });
  }, [savedParcels, selectedParcels, ready]);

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
    void src.setData({ type: "FeatureCollection", features });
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
        id_parcel: `CUSTOM_${crypto.randomUUID().slice(0, 8)}`,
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
                    title={`Vue ${VIEW_LABELS[v]}`}
                    aria-label={`Vue ${VIEW_LABELS[v]}`}
                  >
                    <Icon size={15} />
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className={`map-float-btn map-float-icon-btn ${drawMode ? "is-active" : ""}`}
              onClick={() => {
                if (drawMode) cancelDraft();
                else {
                  setDraftPoints([]);
                  setDrawMode(true);
                }
              }}
              title="Tracer une parcelle manuellement"
              aria-label="Tracer une parcelle manuellement"
              aria-pressed={drawMode}
            >
              <Pencil size={15} />
            </button>
            <button
              type="button"
              className="map-float-btn map-float-icon-btn"
              onClick={toggleExpand}
              title={isExpanded ? "Réduire la carte" : "Agrandir la carte"}
              aria-label={isExpanded ? "Réduire la carte" : "Agrandir la carte"}
              aria-pressed={isExpanded}
            >
              {isExpanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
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
            {rpgErreur && loadingRpg === 0 && zoom >= MIN_RPG_ZOOM && (
              <span className="map-float-badge" role="status">
                Parcelles indisponibles pour le moment. Déplacez la carte pour réessayer.
              </span>
            )}
            {zoom < MIN_RPG_ZOOM && (
              <span className="map-float-badge">Zoomez pour les parcelles</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
