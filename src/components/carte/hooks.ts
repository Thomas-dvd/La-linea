/**
 * Effets React de la carte : création au montage (couches et événements), chargement des parcelles
 * RPG selon la vue, et synchronisation des sources « parcelles enregistrées » et « tracé ».
 */
import { useEffect, type Dispatch, type RefObject, type SetStateAction } from "react";
import type * as maplibregl from "maplibre-gl";
import type { GeoJSONSource } from "maplibre-gl";
import type { RpgFeature } from "../../lib/data/rpg";
import { applyMode, type ViewMode } from "./style";
import { ajouterCouchesParcelles } from "./couches";
import { brancherClic, brancherSurvol } from "./evenements";
import { chargerRpgVisible } from "./chargementRpg";
import { apercuTrace } from "./trace";
import { creerCarte, type CibleCarte } from "./creation";

type CarteRef = RefObject<maplibregl.Map | null>;

/** Écrit des données dans une source GeoJSON de la carte, si elle existe. */
export function publier(m: maplibregl.Map, source: string, data: GeoJSON.FeatureCollection): boolean {
  const src = m.getSource(source) as GeoJSONSource | undefined;
  if (!src) return false;
  void src.setData(data);
  return true;
}

interface OptionsCreation {
  containerRef: RefObject<HTMLDivElement | null>;
  mapRef: CarteRef;
  markerRef: RefObject<maplibregl.Marker | null>;
  modeRef: RefObject<ViewMode>;
  drawModeRef: RefObject<boolean>;
  rpgFeatures: RefObject<Map<string, RpgFeature>>;
  target: CibleCarte;
  clearOrbit: () => void;
  setReady: (v: boolean) => void;
  setZoom: (z: number) => void;
  ajouterPoint: (pt: [number, number]) => void;
  selectionner: (f: RpgFeature) => void;
}

/** Crée la carte au montage, ajoute ses couches au chargement, branche ses événements et la détruit au démontage. */
export function useCreationCarte(o: OptionsCreation) {
  useEffect(() => {
    const container = o.containerRef.current;
    if (!container) return;
    const { m, marker } = creerCarte(container, o.target);
    o.mapRef.current = m;
    o.markerRef.current = marker;

    m.on("load", () => {
      applyMode(m, o.modeRef.current);
      ajouterCouchesParcelles(m);
      o.setReady(true);
    });
    brancherSurvol(m, o.drawModeRef);
    // L'affichage de la sélection suit la liste selectedParcels (voir SearchMap)
    brancherClic(m, {
      drawModeRef: o.drawModeRef,
      rpgFeatures: o.rpgFeatures,
      ajouterPoint: o.ajouterPoint,
      selectionner: o.selectionner,
    });

    const { clearOrbit } = o;
    const onMove = () => o.setZoom(m.getZoom());
    m.on("move", onMove);
    m.on("mousedown", clearOrbit);
    m.on("touchstart", clearOrbit);
    m.on("wheel", clearOrbit);

    const ro = new ResizeObserver(() => {
      m.resize();
    });
    ro.observe(container);

    return () => {
      clearOrbit();
      ro.disconnect();
      m.off("move", onMove);
      m.off("mousedown", clearOrbit);
      m.off("touchstart", clearOrbit);
      m.off("wheel", clearOrbit);
      marker.remove();
      m.remove();
      o.mapRef.current = null;
      o.markerRef.current = null;
      o.setReady(false);
    };
    // Initialisation unique au montage (dépendances omises volontairement) ;
    // les déplacements suivants passent par flyTo.
  }, []);
}

/** Charge les parcelles RPG de la vue, puis à chaque fin de déplacement de la carte. */
export function useChargementRpg(
  mapRef: CarteRef,
  ready: boolean,
  rpgFeatures: RefObject<Map<string, RpgFeature>>,
  loadedCells: RefObject<Set<string>>,
  setLoadingRpg: Dispatch<SetStateAction<number>>,
  setRpgErreur: (v: boolean) => void,
) {
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    const loadRpg = () =>
      chargerRpgVisible(m, {
        rpgFeatures: rpgFeatures.current,
        loadedCells: loadedCells.current,
        carte: () => mapRef.current,
        enCours: (delta) => setLoadingRpg((n) => Math.max(0, n + delta)),
        erreur: setRpgErreur,
      });
    loadRpg();
    m.on("moveend", loadRpg);
    return () => {
      m.off("moveend", loadRpg);
    };
    // Abonnement relancé seulement quand la carte devient prête : les refs et setters sont stables.
  }, [ready]);
}

/** Affiche les parcelles enregistrées en bleu clair (hors celles déjà sélectionnées en doré). */
export function useSynchroEnregistrees(
  mapRef: CarteRef,
  ready: boolean,
  savedParcels: RpgFeature[],
  selectedParcels: RpgFeature[],
) {
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    const selectedIds = new Set(selectedParcels.map((p) => String(p.properties.id_parcel)));
    publier(m, "saved-rpg", {
      type: "FeatureCollection",
      features: savedParcels.filter((p) => !selectedIds.has(String(p.properties.id_parcel))),
    });
  }, [mapRef, savedParcels, selectedParcels, ready]);
}

/** Affiche le tracé en cours et met le curseur en croix pendant le tracé. */
export function useSynchroTrace(mapRef: CarteRef, ready: boolean, drawMode: boolean, draftPoints: [number, number][]) {
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    m.getCanvas().style.cursor = drawMode ? "crosshair" : "";
    publier(m, "draft", apercuTrace(draftPoints));
  }, [mapRef, drawMode, draftPoints, ready]);
}
