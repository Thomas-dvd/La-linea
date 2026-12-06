/**
 * Plan de la parcelle pour la vue 3D : disposition (mélange, rangs alternés ou bandes) et membres
 * d'une recommandation, culture seule ou association.
 */
import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import {
  PLANTS,
  type AssociationRecommendation,
  type CropScore,
  type PlantSpec,
} from "../../Recommendation";
import type { ParcelGeometry } from "./types";
import { stripPlan, type StripProps, type StripSpec } from "./strips";
import { bboxOf } from "./geo";

/** Largeur d'un rang dessiné pour un semis en mélange (visuel uniquement). */
const MIX_ROW_M = 2;

export type UnifiedRecommendation =
  | { kind: "mixte"; score: number; item: AssociationRecommendation }
  | { kind: "simple"; score: number; item: CropScore };

const PLANT_BY_ID = new Map<string, PlantSpec>(PLANTS.map((p) => [p.id, p]));

const CATEGORY_COLORS: Record<string, string> = {
  cereale: "#e9c46a",
  legumineuse: "#76c893",
  oleagineux: "#f4a261",
  couvert: "#95d5b2",
  legume_racine: "#e76f51",
  legume_fruit: "#d62828",
  legume_feuille: "#52b788",
  aromatique: "#9d4edd",
};
/** Couleurs distinctes pour les espèces d'une même association. */
const MEMBER_COLORS = ["#e9c46a", "#2a9d8f", "#e76f51", "#9d4edd", "#76c893"];

const MARKET_GARDEN = new Set(["legume_racine", "legume_fruit", "legume_feuille", "aromatique"]);

export type PlanLayout = "mélange" | "rangs alternés" | "bandes";

export interface PlanMember {
  id: string;
  name: string;
  role?: string;
  heightM: number;
  color: string;
  /** Largeur de bande proposée (m) ; 0 = semis en mélange */
  defaultWidthM: number;
}

export interface PlanSpec {
  label: string;
  layout: PlanLayout;
  maraichage: boolean;
  members: PlanMember[];
}

function layoutOf(text: string): PlanLayout {
  const t = text.toLowerCase();
  if (t.includes("bande")) return "bandes";
  if (t.includes("rang") && !t.includes("sur le rang")) return "rangs alternés";
  if (t.includes("intercal") || t.includes("poquet") || t.includes("entre les")) return "rangs alternés";
  return "mélange";
}

// Largeur par défaut d'une bande ou d'un rang (m), selon la disposition : [maraîchage, autre culture].
const LARGEURS_PAR_DISPOSITION: Record<PlanLayout, [number, number]> = {
  bandes: [1.2, 6],
  "rangs alternés": [0.6, 3],
  mélange: [0, 0],
};

/** Largeur par défaut selon la disposition et la présence de maraîchage. */
function largeurParDefaut(layout: PlanLayout, maraichage: boolean): number {
  const [largeurMaraichage, largeurAutre] = LARGEURS_PAR_DISPOSITION[layout];
  return maraichage ? largeurMaraichage : largeurAutre;
}

/** Espèces et disposition à dessiner pour une recommandation. */
export function planSpec(r: UnifiedRecommendation): PlanSpec {
  if (r.kind === "simple") {
    const p = PLANT_BY_ID.get(r.item.id);
    return {
      label: r.item.common_name,
      layout: "mélange",
      maraichage: MARKET_GARDEN.has(r.item.category),
      members: [
        {
          id: r.item.id,
          name: r.item.common_name,
          heightM: (p?.height_cm ?? 80) / 100,
          color: CATEGORY_COLORS[r.item.category] ?? "#1DA57C",
          defaultWidthM: 0,
        },
      ],
    };
  }
  const plants = r.item.species.map((s) => PLANT_BY_ID.get(s.id));
  const maraichage = plants.some((p) => p && MARKET_GARDEN.has(p.category));
  const layout = layoutOf(r.item.layout_suggestion);
  const width = largeurParDefaut(layout, maraichage);
  return {
    label: r.item.name,
    layout,
    maraichage,
    members: r.item.species.map((s, i) => ({
      id: s.id,
      name: s.common_name,
      role: s.role,
      heightM: (plants[i]?.height_cm ?? 80) / 100,
      color: MEMBER_COLORS[i % MEMBER_COLORS.length],
      defaultWidthM: width,
    })),
  };
}

/**
 * Plan dessiné sur tout le polygone de la parcelle :
 * - culture simple : le polygone entier, à la hauteur de la plante ;
 * - mélange : rangs fins alternés sur tout le polygone, pour distinguer les espèces ;
 * - bandes ou rangs alternés : bandes parallèles découpées sur le contour réel.
 */
export function buildPlan(
  geometry: ParcelGeometry,
  spec: PlanSpec,
  widths: Record<string, number>,
  bearingDeg: number,
): FeatureCollection<Polygon | MultiPolygon, StripProps> {
  const pattern: StripSpec[] = spec.members.map((m) => ({
    name: m.name,
    color: m.color,
    heightM: m.heightM,
    widthM: widths[m.id] ?? m.defaultWidthM,
  }));
  if (pattern.every((p) => p.widthM === 0)) {
    // Mélange de plusieurs espèces : rangs fins alternés pour voir chaque espèce sur la parcelle
    if (spec.members.length > 1) {
      const [w, s, e, n] = bboxOf(geometry);
      const spanM = Math.hypot((e - w) * 111320 * Math.cos((((s + n) / 2) * Math.PI) / 180), (n - s) * 110540);
      const rowM = Math.max(MIX_ROW_M, spanM / 600);
      return stripPlan(geometry, pattern.map((p) => ({ ...p, widthM: rowM })), bearingDeg);
    }
    const tall = [...spec.members].sort((a, b) => b.heightM - a.heightM)[0];
    return {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry,
          properties: { name: spec.label, color: tall.color, heightM: tall.heightM, index: 0 },
        },
      ],
    };
  }
  return stripPlan(geometry, pattern, bearingDeg);
}
