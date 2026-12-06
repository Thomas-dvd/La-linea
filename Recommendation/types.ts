/**
 * Types du moteur : profil de parcelle (tel que Soildata le construit), fiches plantes, règles
 * d'association et résultats de recommandation.
 */
import type { buildParcelProfile } from "../Soildata/profile";

export type ParcelProfile = Awaited<ReturnType<typeof buildParcelProfile>>;

export type RecommendationObjective =
  | "rendement"
  | "resilience_secheresse"
  | "zero_intrant"
  | "maraichage";

export interface RecommendationOptions {
  irrigated?: boolean;
  includeNiche?: boolean;
  phOverride?: number | null;
}

export interface EcoCropRange {
  abs_min: number;
  opt_min: number;
  opt_max: number;
  abs_max: number;
  killing_temp_c?: number | null;
}

export interface PlantSpec {
  id: string;
  common_name: string;
  scientific_name: string;
  botanical_family: string;
  category: string;
  root_depth: "superficielle" | "moyenne" | "profonde";
  root_type: string;
  habit: string;
  height_cm: number;
  nitrogen_fixer: boolean;
  nitrogen_demand: "faible" | "moyen" | "eleve";
  frost_tolerance: "sensible" | "moderee" | "resistante";
  drought_tolerance: "faible" | "moderee" | "elevee";
  light: "plein_soleil" | "mi_ombre" | "ombre";
  soil_structuring: string;
  push_pull_role: string | null;
  incompatible_families: string[];
  incompatible_ids: string[];
  sowing_months: number[];
  harvest_months: number[];
  season: string;
  ecocrop: {
    ph: EcoCropRange;
    temp_c: EcoCropRange;
    rain_mm: EcoCropRange;
    preferred_textures: string[];
    accepted_drainage: string[];
    cycle_days: { min: number; max: number };
  };
  source: string;
}

/**
 * Provenance de la fourchette de LER d'une association :
 * - "publie" : LER ou rendement de mélange publié pour ce couple d'espèces ;
 * - "analogie" : donnée publiée pour un couple proche ou un type de mélange voisin ;
 * - "estimation" : aucune donnée publiée trouvée, fourchette fixée à dire d'expert.
 */
export interface LerSource {
  statut: "publie" | "analogie" | "estimation";
  reference: string;
  url?: string;
}

export interface AssociationRule {
  id: string;
  name: string;
  /** "interculture" : couvert non récolté (engrais vert, mellifère), absent pour une culture de rente. */
  kind?: "interculture";
  species_ids: string[];
  roles: Record<string, string>;
  estimated_ler: { min: number; max: number };
  /** Provenance de `estimated_ler` (renseignée pour tout le catalogue). */
  ler_source?: LerSource;
  layout_suggestion: string;
  reasons: string[];
  sources: string[];
}

export interface WaterBalanceSummary {
  etc_mm: number;
  effective_rain_mm: number;
  soil_reserve_mm: number;
  irrigation_needed_mm: number;
  yield_retention_pct: number;
  peak_month: string | null;
}

export interface CropScore {
  id: string;
  common_name: string;
  scientific_name: string;
  botanical_family: string;
  category: string;
  score: number;
  subscores: {
    soil: number;
    climate: number;
    relief: number;
    rotation: number;
  };
  water_balance?: WaterBalanceSummary | null;
  warnings: string[];
}

export interface AssociationRecommendation {
  id: string;
  name: string;
  score: number;
  estimated_ler: { min: number; max: number };
  ler_source?: LerSource;
  irrigation_needed_mm?: number | null;
  species: {
    id: string;
    common_name: string;
    role: string;
    individual_score: number;
  }[];
  synergy_breakdown: {
    niche_complementarity: number;
    nitrogen_facilitation: number;
    pest_protection: number;
    resilience: number;
  };
  layout_suggestion: string;
  calendar: {
    sowing_months: number[];
    harvest_months: number[];
  };
  reasons: string[];
  warnings: string[];
  sources: string[];
}

export interface RecommendationResult {
  parcel_id: string | null;
  generated_at: string;
  objective: RecommendationObjective;
  site_constraints: string[];
  top_crops: CropScore[];
  top_associations: AssociationRecommendation[];
}
