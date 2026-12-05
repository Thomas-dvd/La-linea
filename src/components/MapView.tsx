import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, LngLatBoundsLike, StyleSpecification } from "maplibre-gl";

// Worker servi tel quel depuis /public (copié à l'installation) : évite sa transformation par Vite.
maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");
import "maplibre-gl/dist/maplibre-gl.css";
import { Box, Layers, Mountain } from "lucide-react";
import type { Parcel } from "../lib/types";
import { fetchRpgInBbox, RPG_GROUP_COLORS, RPG_LATEST, type RpgFeature } from "../lib/data/rpg";

const WMTS = (layer: string, fmt: string, style = "normal") =>
  `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=${style}&TILEMATRIXSET=PM&FORMAT=${fmt}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;

const STYLE: StyleSpecification = {
  version: 8,
  glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
  sources: {
    ortho: { type: "raster", tiles: [WMTS("ORTHOIMAGERY.ORTHOPHOTOS", "image/jpeg")], tileSize: 256, maxzoom: 19, attribution: "© IGN — Géoplateforme" },
    plan: { type: "raster", tiles: [WMTS("GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2", "image/png")], tileSize: 256, maxzoom: 18, attribution: "© IGN — Plan IGN" },
    ignshade: { type: "raster", tiles: [WMTS("ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW", "image/png", "estompage_grayscale")], tileSize: 256, maxzoom: 17, attribution: "Relief © IGN RGE ALTI" },
    dem: { type: "raster-dem", tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, maxzoom: 14, attribution: "Relief : Mapzen Terrain Tiles (SRTM, Copernicus…)" },
  },
  layers: [
    { id: "plan", type: "raster", source: "plan", layout: { visibility: "none" } },
    { id: "ortho", type: "raster", source: "ortho" },
    { id: "ignshade", type: "raster", source: "ignshade", layout: { visibility: "none" }, paint: { "raster-opacity": 0.45 } },
    { id: "hillshade", type: "hillshade", source: "dem", paint: { "hillshade-exaggeration": 0.25, "hillshade-shadow-color": "#1f3d2b" } },
  ],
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
  children?: React.ReactNode;
}

export default function MapView({ parcels, colors, labels, selectedId, showRpg = true, focus, fitToParcels, onSelectRpg, onSelectMine, onPick, draft, strips, flatParcels, children }: MapViewProps) {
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
  const [base, setBase] = useState<"ortho" | "plan">("ortho");
  const [three, setThree] = useState(true);
  const [ready, setReady] = useState(false);
  const [shade, setShade] = useState(false);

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
    m.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");
    m.on("load", () => {
      m.setTerrain({ source: "dem", exaggeration: 1.4 });
      m.addSource("rpg", { type: "geojson", data: { type: "FeatureCollection", features: [] }, promoteId: "id_parcel" });
      m.addLayer({
        id: "rpg-fill", type: "fill", source: "rpg", minzoom: MIN_RPG_ZOOM - 0.5,
        paint: {
          "fill-color": ["coalesce", ["get", ["get", "code_group"], ["literal", RPG_GROUP_COLORS]], "#adb5bd"],
          "fill-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 0.55, 0.28],
        },
      });
      m.addLayer({ id: "rpg-line", type: "line", source: "rpg", minzoom: MIN_RPG_ZOOM - 0.5, paint: { "line-color": "#fffdf7", "line-width": 0.8, "line-opacity": 0.8 } });
      m.addSource("mine", { type: "geojson", data: { type: "FeatureCollection", features: [] }, promoteId: "id" });
      m.addLayer({
        id: "mine-3d", type: "fill-extrusion", source: "mine",
        paint: { "fill-extrusion-color": ["get", "color"], "fill-extrusion-height": ["case", ["get", "selected"], 14, 6], "fill-extrusion-base": 0, "fill-extrusion-opacity": 0.85 },
      });
      m.addLayer({ id: "mine-line", type: "line", source: "mine", paint: { "line-color": ["case", ["get", "selected"], "#c6e55b", "#fffdf7"], "line-width": ["case", ["get", "selected"], 3.5, 1.6] } });
      m.addLayer({
        id: "mine-label", type: "symbol", source: "mine", minzoom: 13,
        layout: { "text-field": ["get", "label"], "text-size": 12, "text-font": ["Noto Sans Regular"], "text-allow-overlap": false },
        paint: { "text-color": "#18231c", "text-halo-color": "#fffdf7", "text-halo-width": 1.6 },
      });
      m.addSource("sel-rpg", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({ id: "sel-rpg-line", type: "line", source: "sel-rpg", paint: { "line-color": "#c6e55b", "line-width": 3.5 } });
      m.addSource("strips", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({
        id: "strips-3d", type: "fill-extrusion", source: "strips",
        paint: { "fill-extrusion-color": ["get", "color"], "fill-extrusion-height": ["*", ["get", "heightM"], 4], "fill-extrusion-opacity": 0.92 },
      });
      m.addSource("draft", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({ id: "draft-fill", type: "fill", source: "draft", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#c6e55b", "fill-opacity": 0.35 } });
      m.addLayer({ id: "draft-line", type: "line", source: "draft", paint: { "line-color": "#c6e55b", "line-width": 2.5, "line-dasharray": [2, 1] } });
      m.addLayer({ id: "draft-pts", type: "circle", source: "draft", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": 5, "circle-color": "#1f3d2b", "circle-stroke-color": "#c6e55b", "circle-stroke-width": 2 } });
      setReady(true);
    });

    let hovered: string | number | null = null;
    m.on("mousemove", "rpg-fill", (e) => {
      m.getCanvas().style.cursor = "pointer";
      const id = e.features?.[0]?.id;
      if (hovered != null) m.setFeatureState({ source: "rpg", id: hovered }, { hover: false });
      hovered = id ?? null;
      if (hovered != null) m.setFeatureState({ source: "rpg", id: hovered }, { hover: true });
    });
    m.on("mouseleave", "rpg-fill", () => {
      m.getCanvas().style.cursor = "";
      if (hovered != null) m.setFeatureState({ source: "rpg", id: hovered }, { hover: false });
      hovered = null;
    });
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
      cbs.current.onPick?.(e.lngLat.lng, e.lngLat.lat);
    });
    const onMove = () => setZoom(m.getZoom());
    m.on("move", onMove);
    return () => m.remove();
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
    ["rpg-fill", "rpg-line"].forEach((l) => m.setLayoutProperty(l, "visibility", showRpg ? "visible" : "none"));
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
        properties: { id: p.id, color: colors?.[p.id] ?? "#c6e55b", selected: p.id === selectedId, label: labels?.[p.id] ?? p.name },
      })),
    });
    if (selectedId && parcels.some((p) => p.id === selectedId)) (m.getSource("sel-rpg") as GeoJSONSource).setData({ type: "FeatureCollection", features: [] });
  }, [parcels, colors, labels, selectedId, ready]);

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
    m.flyTo({ center: [focus.lon, focus.lat], zoom: focus.zoom ?? 15.5, pitch: three ? 55 : 0, bearing: three ? -15 : 0, duration: 2200, essential: true });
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
    m.fitBounds([[w, s], [e, n]] as LngLatBoundsLike, { padding: 80, pitch: three ? 50 : 0, duration: 1500, maxZoom: 16.5 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitToParcels, ready]);

  const toggleBase = () => {
    const m = map.current;
    if (!m) return;
    const next = base === "ortho" ? "plan" : "ortho";
    m.setLayoutProperty("ortho", "visibility", next === "ortho" ? "visible" : "none");
    m.setLayoutProperty("plan", "visibility", next === "plan" ? "visible" : "none");
    setBase(next);
  };
  const toggle3d = () => {
    const m = map.current;
    if (!m) return;
    const next = !three;
    if (next) m.setTerrain({ source: "dem", exaggeration: 1.4 });
    else m.setTerrain(null);
    m.easeTo({ pitch: next ? 55 : 0, duration: 800 });
    setThree(next);
  };

  return (
    <div className="map-wrap">
      <div ref={el} className="map" />
      <div className="map-overlay map-tools">
        <button className="btn sm" onClick={toggleBase} title="Fond de carte">
          <Layers size={15} /> {base === "ortho" ? "Plan IGN" : "Photo aérienne"}
        </button>
        <button className="btn sm" onClick={() => {
          const next = !shade;
          map.current?.setLayoutProperty("ignshade", "visibility", next ? "visible" : "none");
          setShade(next);
        }} title="Ombrage du relief haute précision IGN (RGE ALTI)">
          <Mountain size={15} /> {shade ? "Masquer relief fin" : "Relief fin IGN"}
        </button>
        <button className="btn sm" onClick={toggle3d} title="Relief 3D">
          {three ? <Box size={15} /> : <Mountain size={15} />} {three ? "Vue 2D" : "Relief 3D"}
        </button>
      </div>
      {showRpg && zoom < MIN_RPG_ZOOM && <div className="map-overlay map-hint">Zoomez pour afficher les parcelles agricoles déclarées (RPG {RPG_LATEST})</div>}
      {showRpg && zoom >= MIN_RPG_ZOOM && loadingRpg > 0 && (
        <div className="map-overlay map-hint"><span className="loader" style={{ verticalAlign: "-3px", marginRight: 8 }} />Chargement des parcelles RPG…</div>
      )}
      {rpgError && <div className="map-overlay map-hint" style={{ background: "#7a2a1b" }}>{rpgError} — déplacez la carte pour réessayer</div>}
      {children}
    </div>
  );
}
