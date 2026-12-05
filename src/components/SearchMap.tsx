import { useEffect, useRef, useState, type CSSProperties } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Protocol } from "pmtiles";
import { Check, Layers, Layers2, Loader2, Maximize2, Minimize2, Pencil, X } from "lucide-react";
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
import { areaHa, centroidOf } from "../lib/geo";

maplibregl.setWorkerUrl(`${import.meta.env.BASE_URL}maplibre-gl-worker.mjs`);

const pmtilesProtocol = new Protocol();
maplibregl.addProtocol("pmtiles", pmtilesProtocol.tile);

const WMTS = (layer: string, fmt: string, style = "normal") =>
  `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=${style}&TILEMATRIXSET=PM&FORMAT=${fmt}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;

const BASE_STYLE: StyleSpecification = {
  version: 8,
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
  },
  layers: [
    { id: "plan", type: "raster", source: "plan", layout: { visibility: "none" } },
    { id: "ortho", type: "raster", source: "ortho" },
  ],
};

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

type Basemap = "ortho" | "plan";

interface SearchMapProps {
  target: MapTarget;
  selectedParcels: RpgFeature[];
  multiMode: boolean;
  onToggleMultiMode: () => void;
  onSelectParcel: (parcel: RpgFeature) => void;
  onCreateCustomParcel: (parcel: RpgFeature) => void;
}

export default function SearchMap({
  target,
  selectedParcels,
  multiMode,
  onToggleMultiMode,
  onSelectParcel,
  onCreateCustomParcel,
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

  const [basemap, setBasemap] = useState<Basemap>("ortho");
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
      attributionControl: { compact: true },
    });

    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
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
          "fill-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 0.55, 0.28],
        },
      });
      m.addLayer({
        id: "rpgc-line",
        type: "line",
        source: "rpgc",
        "source-layer": RPGC_SOURCE_LAYER,
        minzoom: MIN_RPG_ZOOM - 0.5,
        paint: {
          "line-color": "#FFFFFF",
          "line-width": 1,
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
          "fill-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 0.55, 0.28],
        },
      });
      m.addLayer({
        id: "rpg-line",
        type: "line",
        source: "rpg",
        minzoom: MIN_RPG_ZOOM - 0.5,
        paint: {
          "line-color": "#FFFFFF",
          "line-width": 0.9,
          "line-opacity": 0.85,
        },
      });

      // 3. Contour des parcelles sélectionnées
      m.addSource("sel-rpg", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      m.addLayer({
        id: "sel-rpg-line",
        type: "line",
        source: "sel-rpg",
        paint: { "line-color": "#1DA57C", "line-width": 3.5 },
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
          m.easeTo({ center: centroidOf(f.geometry), duration: 450 });
          onSelectRef.current(f);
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
          m.easeTo({ center: centroidOf(f.geometry), duration: 450 });
          onSelectRef.current(f);
          return;
        }
      }
    });

    const onMove = () => setZoom(m.getZoom());
    m.on("move", onMove);

    const ro = new ResizeObserver(() => {
      m.resize();
    });
    ro.observe(containerRef.current);

    return () => {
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
      duration: 900,
      essential: true,
    });
  }, [target.lon, target.lat, target.zoom, target.hideMarker]);

  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    m.setLayoutProperty("ortho", "visibility", basemap === "ortho" ? "visible" : "none");
    m.setLayoutProperty("plan", "visibility", basemap === "plan" ? "visible" : "none");
  }, [basemap, ready]);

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
      window.requestAnimationFrame(() => mapRef.current?.resize());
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
            <button
              type="button"
              className="map-float-btn"
              onClick={() => setBasemap((b) => (b === "ortho" ? "plan" : "ortho"))}
              title="Changer le fond de carte"
            >
              <Layers size={14} />
              <span>{basemap === "ortho" ? "Satellite" : "Plan"}</span>
            </button>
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
        </div>
      </div>
    </div>
  );
}
