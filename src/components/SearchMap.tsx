/**
 * Carte MapLibre : fonds IGN, parcelles RPG (IGN) et hors PAC (INRAE) chargées par cases selon la vue,
 * sélection au clic, tracé manuel d'une parcelle et plein écran.
 * Les couches, les événements, le chargement et le tracé sont dans le dossier carte/.
 */
import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import { Protocol } from "pmtiles";
import type { RpgFeature } from "../lib/data/rpg";
import { bboxOf } from "../lib/geo";
import { applyMode, DEFAULT_PITCH, MAX_PITCH, mergeParts, MIN_RPG_ZOOM, type ViewMode } from "./carte/style";
import { parcelleTracee } from "./carte/trace";
import { publier, useChargementRpg, useCreationCarte, useSynchroEnregistrees, useSynchroTrace } from "./carte/hooks";
import { useOrbite } from "./carte/useOrbite";
import { useCarteAgrandie } from "./carte/useCarteAgrandie";
import { CommandesCarte } from "./carte/CommandesCarte";

maplibregl.setWorkerUrl(`${import.meta.env.BASE_URL}maplibre-gl-worker.mjs`);

const pmtilesProtocol = new Protocol();
maplibregl.addProtocol("pmtiles", pmtilesProtocol.tile);

/** Clé d'une cible de carte : un changement de clé déclenche un vol vers la nouvelle cible. */
const cleCible = (t: MapTarget) => `${t.lon}:${t.lat}:${t.zoom ?? ""}:${t.hideMarker ?? ""}`;
/** Clé d'une sélection de parcelles (identifiants dans l'ordre). */
const cleSelection = (ps: RpgFeature[]) => ps.map((p) => String(p.properties.id_parcel)).join(",");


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
}: Readonly<SearchMapProps>) {
  const masqueRef = useRef(masqueDroite);
  masqueRef.current = masqueDroite;
  const marges = (base: number) => ({ top: base, bottom: base, left: base, right: base + masqueRef.current });
  const containerRef = useRef<HTMLDivElement | null>(null);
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

  const { clearOrbit, orbitApresVol } = useOrbite(mapRef);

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
  const agrandie = useCarteAgrandie(mapRef, () => fitSelection());
  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(target.zoom ?? 14.5);
  const [loadingRpg, setLoadingRpg] = useState(0);
  // Service des parcelles (API Carto IGN) en panne : on le dit au lieu d'une carte sans parcelles cliquables
  const [rpgErreur, setRpgErreur] = useState(false);
  const lastTargetKeyRef = useRef(cleCible(target));
  const lastSelectionKeyRef = useRef(cleSelection(selectedParcels));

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

  useCreationCarte({ containerRef, mapRef, markerRef, modeRef, drawModeRef, rpgFeatures, target, clearOrbit,
    setReady, setZoom,
    ajouterPoint: (pt) => setDraftPoints((prev) => [...prev, pt]),
    selectionner: (f) => onSelectRef.current(mergeParts(f)),
  });
  useChargementRpg(mapRef, ready, rpgFeatures, loadedCells, setLoadingRpg, setRpgErreur);
  useSynchroEnregistrees(mapRef, ready, savedParcels, selectedParcels);
  useSynchroTrace(mapRef, ready, drawMode, draftPoints);

  // Vol vers une nouvelle cible (adresse ou commune) et déplacement du repère
  useEffect(() => {
    const key = cleCible(target);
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
    if (!publier(m, "sel-rpg", { type: "FeatureCollection", features: selectedParcels })) return;
    // Cadrage sur l'ensemble de la sélection
    if (!selectedParcels.length) {
      selectedGeomRef.current = null;
      lastSelectionKeyRef.current = "";
      return;
    }
    const selKey = cleSelection(selectedParcels);
    const changedSinceLoad = selKey !== lastSelectionKeyRef.current;
    lastSelectionKeyRef.current = selKey;

    selectedGeomRef.current = {
      type: "MultiPolygon",
      coordinates: selectedParcels.flatMap((p) =>
        p.geometry.type === "Polygon" ? [p.geometry.coordinates] : p.geometry.coordinates,
      ),
    };
    fitSelection(undefined, changedSinceLoad);
    // fitSelection omis volontairement : recréé à chaque rendu, il relancerait le cadrage.
  }, [selectedParcels, ready]);

  const validateDraft = () => {
    if (draftPoints.length < 3) return;
    const customFeature = parcelleTracee(draftPoints);
    setDrawMode(false);
    setDraftPoints([]);
    onCreateCustomParcel(customFeature);
  };

  const cancelDraft = () => {
    setDrawMode(false);
    setDraftPoints([]);
  };

  const basculerTrace = () => {
    if (drawMode) cancelDraft();
    else {
      setDraftPoints([]);
      setDrawMode(true);
    }
  };

  const { slotRef, cardRef, isExpanded, isDetached, slotHeight, cardStyle, toggleExpand } = agrandie;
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
          <CommandesCarte
            mode={mode}
            onMode={changeMode}
            drawMode={drawMode}
            nbPoints={draftPoints.length}
            onBasculerTrace={basculerTrace}
            onValider={validateDraft}
            onAnnuler={cancelDraft}
            isExpanded={isExpanded}
            onToggleExpand={toggleExpand}
            loadingRpg={loadingRpg}
            rpgErreur={rpgErreur}
            zoom={zoom}
            minRpgZoom={MIN_RPG_ZOOM}
          />
        </div>
      </div>
    </div>
  );
}
