import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, LngLatBoundsLike, StyleSpecification } from "maplibre-gl";

// Worker servi tel quel depuis /public (copié à l'installation) : évite sa transformation par Vite.
maplibregl.setWorkerUrl(`${import.meta.env.BASE_URL}maplibre-gl-worker.mjs`);
import "maplibre-gl/dist/maplibre-gl.css";
import { Protocol } from "pmtiles";
import { Box, Map as MapIcon, Orbit, Pause, Satellite } from "lucide-react";
import type { Parcel } from "../lib/types";
import { fetchRpgInBbox, RPG_GROUP_COLORS, RPG_LATEST, type RpgFeature } from "../lib/data/rpg";
import { complementFeature, RPGC_LABEL, RPGC_SOURCE_LAYER, RPGC_URL } from "../lib/data/rpgComplement";

// Tuiles PMTiles (parcelles hors PAC) lues par plages HTTP, sans serveur de tuiles.
const pmtiles = new Protocol();
maplibregl.addProtocol("pmtiles", pmtiles.tile);

const WMTS = (layer: string, fmt: string, style = "normal") =>
  `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=${style}&TILEMATRIXSET=PM&FORMAT=${fmt}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;

const STYLE: StyleSpecification = {
  version: 8,
  glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
  sources: {
    ortho: { type: "raster", tiles: [WMTS("ORTHOIMAGERY.ORTHOPHOTOS", "image/jpeg")], tileSize: 256, maxzoom: 19, attribution: "© IGN — Géoplateforme" },
    plan: { type: "raster", tiles: [WMTS("GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2", "image/png")], tileSize: 256, maxzoom: 18, attribution: "© IGN — Plan IGN" },
    ignshade: { type: "raster", tiles: [WMTS("ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW", "image/png", "estompage_grayscale")], tileSize: 256, maxzoom: 17, attribution: "Relief © IGN RGE ALTI" },
    bdtopo: { type: "vector", tiles: ["https://data.geopf.fr/tms/1.0.0/BDTOPO/{z}/{x}/{y}.pbf"], minzoom: 15, maxzoom: 19, attribution: "Bâtiments © IGN BD TOPO" },
    dem: { type: "raster-dem", tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, maxzoom: 14, attribution: "Relief : Mapzen Terrain Tiles (SRTM, Copernicus…)" },
  },
  layers: [
    { id: "plan", type: "raster", source: "plan", layout: { visibility: "none" } },
    { id: "ortho", type: "raster", source: "ortho" },
    { id: "ignshade", type: "raster", source: "ignshade", layout: { visibility: "none" }, paint: { "raster-opacity": 0.45 } },
    { id: "hillshade", type: "hillshade", source: "dem", paint: { "hillshade-exaggeration": 0.25, "hillshade-shadow-color": "#19170F" } },
    {
      id: "buildings-3d", type: "fill-extrusion", source: "bdtopo", "source-layer": "batiment", minzoom: 14.5,
      layout: { visibility: "none" },
      paint: {
        "fill-extrusion-color": ["match", ["get", "nature"], ["Bâtiment agricole", "Silo", "Serre"], "#d9cdb4", "#ebe6dc"],
        "fill-extrusion-height": ["coalesce", ["get", "hauteur"], 6],
        "fill-extrusion-opacity": ["interpolate", ["linear"], ["zoom"], 14.5, 0, 15.5, 0.92],
        "fill-extrusion-vertical-gradient": true,
      },
    },
  ],
};

export type ViewMode = "plan" | "satellite" | "3d";
const VIEW_LABELS: Record<ViewMode, string> = { plan: "Plan", satellite: "Satellite", "3d": "3D" };
const VIEW_ICONS = { plan: MapIcon, satellite: Satellite, "3d": Box } as const;
const SKY = {
  "sky-color": "#a9c8e8",
  "horizon-color": "#eef3f6",
  "fog-color": "#f3efe6",
  "sky-horizon-blend": 0.6,
  "horizon-fog-blend": 0.7,
  "fog-ground-blend": 0.35,
  "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 10, 0.8, 16, 0.2],
};

const CELL = 0.02;
const MIN_RPG_ZOOM = 13.6;

export interface MapViewProps {
  parcels: Parcel[];
  /** Couleur par parcelle (sinon couleur de la culture) */
  colors?: Record<string, string>;
  labels?: Record<string, string>;
  selectedId?: string | null;
  showRpg?: boolean;
  focus?: { lon: number; lat: number; zoom?: number; key: number } | null;
  fitToParcels?: number;
  onSelectRpg?: (f: RpgFeature) => void;
  onSelectMine?: (id: string) => void;
  onPick?: (lon: number, lat: number) => void;
  /** Polygone en cours de dessin */
  draft?: [number, number][];
  /** Plan de bandes à afficher en 3D (hauteur réelle des plantes, exagérée) */
  strips?: GeoJSON.FeatureCollection | null;
  /** Parcelles affichées à plat (contour seul) */
  flatParcels?: boolean;
  /** Largeur (px) masquée à droite par un panneau : la carte se recentre sur la partie visible */
  insetRight?: number;
  /** Parcelle RPG mise en évidence (contour vert) ; null pour l'effacer */
  highlight?: RpgFeature | null;
  /** Boutons ajoutés à la barre d'outils en haut à droite */
  tools?: React.ReactNode;
  children?: React.ReactNode;
}

export default function MapView({ parcels, colors, labels, selectedId, showRpg = true, focus, fitToParcels, onSelectRpg, onSelectMine, onPick, draft, strips, flatParcels, insetRight = 0, highlight, tools, children }: MapViewProps) {
  const inset = useRef(insetRight);
  inset.current = insetRight;
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const rpgFeatures = useRef(new Map<string, RpgFeature>());
  const loadedCells = useRef(new Set<string>());
  const cbs = useRef({ onSelectRpg, onSelectMine, onPick, showRpg });
  cbs.current = { onSelectRpg, onSelectMine, onPick, showRpg };
  const drafting = useRef(false);
  drafting.current = !!draft;
  const [zoom, setZoom] = useState(6);
  const [loadingRpg, setLoadingRpg] = useState(0);
  const [rpgError, setRpgError] = useState<string | null>(null);
  const [mode, setMode] = useState<ViewMode>("3d");
  const three = mode === "3d";
  const [ready, setReady] = useState(false);
  const [touring, setTouring] = useState(false);
  const tour = useRef<number | null>(null);

  useEffect(() => {
    if (!el.current) return;
    const m = new maplibregl.Map({
      container: el.current,
      style: STYLE,
      center: [2.4, 46.6],
      zoom: 5.3,
      pitch: 0,
      maxPitch: 75,
      attributionControl: { compact: true },
    });
    map.current = m;
    m.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");
    m.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, fitBoundsOptions: { maxZoom: 16 } }), "bottom-right");
    m.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");
    m.on("load", () => {
      applyMode(m, "3d");
      m.addSource("rpg", { type: "geojson", data: { type: "FeatureCollection", features: [] }, promoteId: "id_parcel" });
      m.addLayer({
        id: "rpg-fill", type: "fill", source: "rpg", minzoom: MIN_RPG_ZOOM - 0.5,
        paint: {
          "fill-color": ["coalesce", ["get", ["get", "code_group"], ["literal", RPG_GROUP_COLORS]], "#adb5bd"],
          "fill-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 0.55, 0.28],
        },
      });
      m.addLayer({ id: "rpg-line", type: "line", source: "rpg", minzoom: MIN_RPG_ZOOM - 0.5, paint: { "line-color": "#FFFFFF", "line-width": 0.8, "line-opacity": 0.8 } });
      // Parcelles hors PAC : même palette, contour pointillé pour les distinguer
      m.addSource("rpgc", { type: "vector", url: `pmtiles://${RPGC_URL}`, promoteId: { [RPGC_SOURCE_LAYER]: "id" }, attribution: `${RPGC_LABEL} © INRAE` });
      m.addLayer({
        id: "rpgc-fill", type: "fill", source: "rpgc", "source-layer": RPGC_SOURCE_LAYER, minzoom: MIN_RPG_ZOOM - 0.5,
        paint: {
          "fill-color": ["coalesce", ["get", ["to-string", ["get", "grp"]], ["literal", RPG_GROUP_COLORS]], "#adb5bd"],
          "fill-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 0.55, 0.28],
        },
      });
      m.addLayer({
        id: "rpgc-line", type: "line", source: "rpgc", "source-layer": RPGC_SOURCE_LAYER, minzoom: MIN_RPG_ZOOM - 0.5,
        paint: { "line-color": "#FFFFFF", "line-width": 1, "line-opacity": 0.9, "line-dasharray": [2, 1.5] },
      });
      m.addSource("mine", { type: "geojson", data: { type: "FeatureCollection", features: [] }, promoteId: "id" });
      m.addLayer({
        id: "mine-3d", type: "fill-extrusion", source: "mine",
        paint: { "fill-extrusion-color": ["get", "color"], "fill-extrusion-height": ["case", ["get", "selected"], 2.5, 1], "fill-extrusion-base": 0, "fill-extrusion-opacity": 0.55 },
      });
      m.addLayer({ id: "mine-line", type: "line", source: "mine", paint: { "line-color": ["case", ["get", "selected"], "#3fb37f", "#FFFFFF"], "line-width": ["case", ["get", "selected"], 3.5, 1.6] } });
      m.addLayer({
        id: "mine-label", type: "symbol", source: "mine", minzoom: 13,
        layout: { "text-field": ["get", "label"], "text-size": 12, "text-font": ["Noto Sans Regular"], "text-allow-overlap": false },
        paint: { "text-color": "#19170F", "text-halo-color": "#FFFFFF", "text-halo-width": 1.6 },
      });
      m.addSource("sel-rpg", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({ id: "sel-rpg-line", type: "line", source: "sel-rpg", paint: { "line-color": "#1DA57C", "line-width": 3.5 } });
      m.addSource("strips", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({
        id: "strips-3d", type: "fill-extrusion", source: "strips",
        paint: { "fill-extrusion-color": ["get", "color"], "fill-extrusion-height": ["*", ["get", "heightM"], 4], "fill-extrusion-opacity": 0.92 },
      });
      m.addSource("draft", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({ id: "draft-fill", type: "fill", source: "draft", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#1DA57C", "fill-opacity": 0.35 } });
      m.addLayer({ id: "draft-line", type: "line", source: "draft", paint: { "line-color": "#1DA57C", "line-width": 2.5, "line-dasharray": [2, 1] } });
      m.addLayer({ id: "draft-pts", type: "circle", source: "draft", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": 5, "circle-color": "#19170F", "circle-stroke-color": "#1DA57C", "circle-stroke-width": 2 } });
      setReady(true);
    });

    // Survol : RPG officiel (GeoJSON) et complément hors PAC (tuiles vectorielles)
    const hoverTargets = [
      { layer: "rpg-fill", target: { source: "rpg" } },
      { layer: "rpgc-fill", target: { source: "rpgc", sourceLayer: RPGC_SOURCE_LAYER } },
    ];
    for (const { layer, target } of hoverTargets) {
      let hovered: string | number | null = null;
      m.on("mousemove", layer, (e) => {
        m.getCanvas().style.cursor = "pointer";
        const id = e.features?.[0]?.id;
        if (hovered != null) m.setFeatureState({ ...target, id: hovered }, { hover: false });
        hovered = id ?? null;
        if (hovered != null) m.setFeatureState({ ...target, id: hovered }, { hover: true });
      });
      m.on("mouseleave", layer, () => {
        m.getCanvas().style.cursor = "";
        if (hovered != null) m.setFeatureState({ ...target, id: hovered }, { hover: false });
        hovered = null;
      });
    }
    m.on("mouseenter", "mine-3d", () => (m.getCanvas().style.cursor = "pointer"));
    m.on("mouseleave", "mine-3d", () => (m.getCanvas().style.cursor = ""));
    m.on("click", (e) => {
      if (drafting.current) {
        cbs.current.onPick?.(e.lngLat.lng, e.lngLat.lat);
        return;
      }
      const mine = m.queryRenderedFeatures(e.point, { layers: ["mine-3d"] });
      if (mine.length && cbs.current.onSelectMine) {
        cbs.current.onSelectMine(String(mine[0].properties.id));
        return;
      }
      const rpg = m.getLayer("rpg-fill") ? m.queryRenderedFeatures(e.point, { layers: ["rpg-fill"] }) : [];
      if (rpg.length && cbs.current.onSelectRpg) {
        const f = rpgFeatures.current.get(String(rpg[0].properties.id_parcel));
        if (f) {
          (m.getSource("sel-rpg") as GeoJSONSource).setData(f);
          cbs.current.onSelectRpg(f);
          return;
        }
      }
      const comp = m.getLayer("rpgc-fill") ? m.queryRenderedFeatures(e.point, { layers: ["rpgc-fill"] }) : [];
      if (comp.length && cbs.current.onSelectRpg) {
        // Une parcelle peut être découpée sur plusieurs tuiles : on rassemble ses morceaux.
        const id = comp[0].properties.id;
        const pieces = m.querySourceFeatures("rpgc", { sourceLayer: RPGC_SOURCE_LAYER, filter: ["==", ["get", "id"], id] });
        const f = complementFeature(pieces.length ? pieces : comp);
        if (f) {
          (m.getSource("sel-rpg") as GeoJSONSource).setData(f);
          cbs.current.onSelectRpg(f);
          return;
        }
      }
      cbs.current.onPick?.(e.lngLat.lng, e.lngLat.lat);
    });
    const onMove = () => setZoom(m.getZoom());
    m.on("move", onMove);
    const stopTour = () => {
      if (tour.current != null) cancelAnimationFrame(tour.current);
      tour.current = null;
      setTouring(false);
    };
    m.on("mousedown", stopTour);
    m.on("touchstart", stopTour);
    m.on("wheel", stopTour);
    return () => {
      stopTour();
      m.remove();
    };
  }, []);

  // Chargement du RPG par cellules au fil des déplacements
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    let timer: ReturnType<typeof setTimeout>;
    const load = () => {
      if (!cbs.current.showRpg || m.getZoom() < MIN_RPG_ZOOM) return;
      const b = m.getBounds();
      const cells: [number, number][] = [];
      for (let x = Math.floor(b.getWest() / CELL); x <= Math.floor(b.getEast() / CELL); x++)
        for (let y = Math.floor(b.getSouth() / CELL); y <= Math.floor(b.getNorth() / CELL); y++) {
          const k = `${x}:${y}`;
          if (!loadedCells.current.has(k)) cells.push([x, y]);
        }
      if (cells.length > 16) return;
      cells.forEach(([x, y]) => {
        const k = `${x}:${y}`;
        loadedCells.current.add(k);
        setLoadingRpg((n) => n + 1);
        fetchRpgInBbox([x * CELL, y * CELL, (x + 1) * CELL, (y + 1) * CELL], RPG_LATEST)
          .then((fs) => {
            fs.forEach((f) => rpgFeatures.current.set(f.properties.id_parcel, f));
            (m.getSource("rpg") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: [...rpgFeatures.current.values()] });
            setRpgError(null);
          })
          .catch((e: Error) => {
            loadedCells.current.delete(k);
            setRpgError(e.message);
          })
          .finally(() => setLoadingRpg((n) => n - 1));
      });
    };
    const onEnd = () => {
      clearTimeout(timer);
      timer = setTimeout(load, 350);
    };
    m.on("moveend", onEnd);
    load();
    return () => {
      m.off("moveend", onEnd);
      clearTimeout(timer);
    };
  }, [ready, showRpg]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    ["rpg-fill", "rpg-line", "rpgc-fill", "rpgc-line"].forEach((l) => m.setLayoutProperty(l, "visibility", showRpg ? "visible" : "none"));
  }, [showRpg, ready]);

  // Parcelles de l'exploitation
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    (m.getSource("mine") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: parcels.map((p) => ({
        type: "Feature",
        id: p.id,
        geometry: p.geometry,
        properties: { id: p.id, color: colors?.[p.id] ?? "#1DA57C", selected: p.id === selectedId, label: labels?.[p.id] ?? p.name },
      })),
    });
  }, [parcels, colors, labels, selectedId, ready]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready || highlight === undefined) return;
    (m.getSource("sel-rpg") as GeoJSONSource).setData(highlight ?? { type: "FeatureCollection", features: [] });
  }, [highlight, ready]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    (m.getSource("strips") as GeoJSONSource).setData(strips ?? { type: "FeatureCollection", features: [] });
  }, [strips, ready]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    m.setLayoutProperty("mine-3d", "visibility", flatParcels ? "none" : "visible");
  }, [flatParcels, ready]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const pts = draft ?? [];
    const features: GeoJSON.Feature[] = pts.map((c) => ({ type: "Feature", geometry: { type: "Point", coordinates: c }, properties: {} }));
    if (pts.length >= 3) features.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [[...pts, pts[0]]] }, properties: {} });
    else if (pts.length === 2) features.push({ type: "Feature", geometry: { type: "LineString", coordinates: pts }, properties: {} });
    (m.getSource("draft") as GeoJSONSource).setData({ type: "FeatureCollection", features });
    m.getCanvas().style.cursor = draft ? "crosshair" : "";
  }, [draft, ready]);

  useEffect(() => {
    const m = map.current;
    if (!m || !focus) return;
    m.flyTo({ center: [focus.lon, focus.lat], zoom: focus.zoom ?? 15.5, pitch: three ? 62 : 0, bearing: three ? -20 : 0, duration: 2200, essential: true, padding: { top: 0, bottom: 0, left: 0, right: inset.current } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.key]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready || !fitToParcels || !parcels.length) return;
    let w = 180, s = 90, e = -180, n = -90;
    for (const p of parcels) {
      const rings = p.geometry.type === "Polygon" ? [p.geometry.coordinates] : p.geometry.coordinates;
      for (const poly of rings) for (const [x, y] of poly[0]) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
    }
    // Le décalage du panneau est porté par le padding de la carte ; fitBounds y ajoute sa marge de 80 px
    m.setPadding({ top: 0, bottom: 0, left: 0, right: inset.current });
    m.fitBounds([[w, s], [e, n]] as LngLatBoundsLike, { padding: 80, pitch: three ? 50 : 0, duration: 1500, maxZoom: 16.5 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitToParcels, ready]);

  const changeMode = (next: ViewMode) => {
    const m = map.current;
    if (!m || next === mode) return;
    applyMode(m, next);
    m.easeTo({ pitch: next === "3d" ? 62 : 0, bearing: next === "3d" ? m.getBearing() : 0, duration: 900 });
    setMode(next);
  };

  const toggleTour = () => {
    const m = map.current;
    if (!m) return;
    if (touring) {
      if (tour.current != null) cancelAnimationFrame(tour.current);
      tour.current = null;
      setTouring(false);
      return;
    }
    if (mode !== "3d") changeMode("3d");
    let last = performance.now();
    const step = (t: number) => {
      m.setBearing(m.getBearing() + ((t - last) / 1000) * 9);
      last = t;
      tour.current = requestAnimationFrame(step);
    };
    m.easeTo({ pitch: 65, duration: 600 });
    tour.current = requestAnimationFrame(step);
    setTouring(true);
  };

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const padding = { top: 0, bottom: 0, left: 0, right: insetRight };
    // Un vol en cours (flyTo/fitBounds) intègre déjà ce décalage : ne pas l'interrompre
    if (m.isMoving()) m.once("moveend", () => m.easeTo({ padding, duration: 200 }));
    else m.easeTo({ padding, duration: 300 });
  }, [insetRight]);

  return (
    <div className="map-wrap">
      <div ref={el} className="map" />
      <div className="map-overlay map-tools no-print">
        {zoom >= 12 && (
          <button className={`float tool-btn${touring ? " on" : ""}`} onClick={toggleTour} title={touring ? "Arrêter la rotation" : "Tourner autour du centre de la carte"}>
            {touring ? <Pause size={15} /> : <Orbit size={15} />}
            <span className="label">{touring ? "Arrêter" : "Visite 3D"}</span>
          </button>
        )}
        <div className="float seg" role="radiogroup" aria-label="Type de vue">
          {(Object.keys(VIEW_LABELS) as ViewMode[]).map((v) => {
            const Icon = VIEW_ICONS[v];
            return (
              <button key={v} role="radio" aria-checked={mode === v} className={mode === v ? "active" : ""} onClick={() => changeMode(v)} title={VIEW_LABELS[v]}>
                <Icon size={14} /> <span className="label">{VIEW_LABELS[v]}</span>
              </button>
            );
          })}
        </div>
        {tools}
      </div>
      {showRpg && zoom < MIN_RPG_ZOOM && <div className="map-overlay map-status float no-print">Zoomez sur une commune pour afficher les parcelles déclarées ({RPG_LATEST})</div>}
      {showRpg && zoom >= MIN_RPG_ZOOM && loadingRpg > 0 && (
        <div className="map-overlay map-status float no-print"><span className="loader" /> Chargement des parcelles…</div>
      )}
      {rpgError && <div className="map-overlay map-status float err">{rpgError}. Déplacez la carte pour réessayer.</div>}
      {three && zoom >= 13 && !touring && !draft && (
        <div className="map-overlay map-help float no-print">Clic droit et glisser pour pivoter · molette pour zoomer</div>
      )}
      {children}
    </div>
  );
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
