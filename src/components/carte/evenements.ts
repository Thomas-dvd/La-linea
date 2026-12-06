/**
 * Gestionnaires d'événements de la carte : survol des parcelles (mise en évidence) et clic
 * (sélection d'une parcelle RPG ou hors PAC, ou ajout d'un sommet en mode tracé).
 */
import type * as maplibregl from "maplibre-gl";
import type { RefObject } from "react";
import type { RpgFeature } from "../../lib/data/rpg";
import { complementFeature, RPGC_SOURCE_LAYER } from "../../lib/data/rpgComplement";

/** Source (et couche de tuiles) dont on modifie l'état de survol. */
type Cible = { source: string; sourceLayer?: string };

/** Met en évidence la parcelle survolée d'une couche et remet le curseur à la sortie. */
function brancherSurvolCouche(
  m: maplibregl.Map,
  layer: string,
  sourceTarget: Cible,
  drawModeRef: RefObject<boolean>,
) {
  let hovered: string | number | null = null;
  const eteindre = () => {
    if (hovered != null) m.setFeatureState({ ...sourceTarget, id: hovered }, { hover: false });
  };
  m.on("mousemove", layer, (e) => {
    if (drawModeRef.current) return;
    m.getCanvas().style.cursor = "pointer";
    const id = e.features?.[0]?.id;
    eteindre();
    hovered = id ?? null;
    if (hovered != null) m.setFeatureState({ ...sourceTarget, id: hovered }, { hover: true });
  });
  m.on("mouseleave", layer, () => {
    if (!drawModeRef.current) m.getCanvas().style.cursor = "";
    eteindre();
    hovered = null;
  });
}

/** Survol des parcelles RPG IGN puis hors PAC. */
export function brancherSurvol(m: maplibregl.Map, drawModeRef: RefObject<boolean>) {
  brancherSurvolCouche(m, "rpg-fill", { source: "rpg" }, drawModeRef);
  brancherSurvolCouche(m, "rpgc-fill", { source: "rpgc", sourceLayer: RPGC_SOURCE_LAYER }, drawModeRef);
}

/** Parcelle RPG IGN sous le point cliqué, retrouvée dans le cache des parcelles chargées. */
function parcelleRpgSous(
  m: maplibregl.Map,
  point: maplibregl.PointLike,
  rpgFeatures: Map<string, RpgFeature>,
): RpgFeature | undefined {
  if (!m.getLayer("rpg-fill")) return undefined;
  const rpg = m.queryRenderedFeatures(point, { layers: ["rpg-fill"] });
  if (!rpg.length) return undefined;
  return rpgFeatures.get(String(rpg[0].properties.id_parcel));
}

/** Parcelle hors PAC sous le point cliqué, recomposée à partir de tous ses morceaux de tuiles. */
function parcelleHorsPacSous(m: maplibregl.Map, point: maplibregl.PointLike): RpgFeature | null {
  if (!m.getLayer("rpgc-fill")) return null;
  const comp = m.queryRenderedFeatures(point, { layers: ["rpgc-fill"] });
  if (!comp.length) return null;
  const id = comp[0].properties.id;
  const pieces = m.querySourceFeatures("rpgc", {
    sourceLayer: RPGC_SOURCE_LAYER,
    filter: ["==", ["get", "id"], id],
  });
  return complementFeature(pieces.length ? pieces : comp);
}

interface OptionsClic {
  drawModeRef: RefObject<boolean>;
  rpgFeatures: RefObject<Map<string, RpgFeature>>;
  ajouterPoint: (pt: [number, number]) => void;
  selectionner: (f: RpgFeature) => void;
}

/** Clic sur la carte : sommet du tracé en cours, sinon parcelle RPG, sinon parcelle hors PAC. */
export function brancherClic(m: maplibregl.Map, o: OptionsClic) {
  m.on("click", (e) => {
    if (o.drawModeRef.current) {
      o.ajouterPoint([e.lngLat.lng, e.lngLat.lat]);
      return;
    }
    const f = parcelleRpgSous(m, e.point, o.rpgFeatures.current) ?? parcelleHorsPacSous(m, e.point);
    if (f) o.selectionner(f);
  });
}
