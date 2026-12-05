import { useEffect, useRef, useState, type CSSProperties } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Protocol } from "pmtiles";
import { Layers, Loader2, Maximize2, Minimize2 } from "lucide-react";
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
import { centroidOf } from "../lib/geo";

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
  onSelectParcel: (parcel: RpgFeature) => void;
}

export default function SearchMap({ target, onSelectParcel }: SearchMapProps) {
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

      // 3. Contour de la parcelle sélectionnée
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

      setReady(true);
    });

    const hoverTargets = [
      { layer: "rpg-fill", sourceTarget: { source: "rpg" } },
      { layer: "rpgc-fill", sourceTarget: { source: "rpgc", sourceLayer: RPGC_SOURCE_LAYER } },
    ];
    for (const { layer, sourceTarget } of hoverTargets) {
      let hovered: string | number | null = null;
      m.on("mousemove", layer, (e) => {
        m.getCanvas().style.cursor = "pointer";
        const id = e.features?.[0]?.id;
        if (hovered != null) m.setFeatureState({ ...sourceTarget, id: hovered }, { hover: false });
        hovered = id ?? null;
        if (hovered != null) m.setFeatureState({ ...sourceTarget, id: hovered }, { hover: true });
      });
      m.on("mouseleave", layer, () => {
        m.getCanvas().style.cursor = "";
        if (hovered != null) m.setFeatureState({ ...sourceTarget, id: hovered }, { hover: false });
        hovered = null;
      });
    }

    m.on("click", (e) => {
      const rpg = m.getLayer("rpg-fill")
        ? m.queryRenderedFeatures(e.point, { layers: ["rpg-fill"] })
        : [];
      if (rpg.length) {
        const f = rpgFeatures.current.get(String(rpg[0].properties.id_parcel));
        if (f) {
          (m.getSource("sel-rpg") as GeoJSONSource).setData(f);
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
          (m.getSource("sel-rpg") as GeoJSONSource).setData(f);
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
              className="map-float-btn"
              onClick={toggleExpand}
              title={isExpanded ? "Réduire la carte" : "Agrandir la carte"}
              aria-label={isExpanded ? "Réduire la carte" : "Agrandir la carte"}
              aria-pressed={isExpanded}
            >
              {isExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              <span>{isExpanded ? "Réduire" : "Plein écran"}</span>
            </button>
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
