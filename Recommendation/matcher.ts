import plantsData from "./data/plants.json";
import associationsData from "./data/associations.json";
import { scorePlant } from "./suitability";
import type {
  AssociationRecommendation,
  AssociationRule,
  CropScore,
  ParcelProfile,
  PlantSpec,
  RecommendationObjective,
  RecommendationResult,
} from "./types";

export const PLANTS = plantsData as PlantSpec[];
export const ASSOCIATIONS = associationsData as unknown as AssociationRule[];

const PLANT_BY_ID = new Map<string, PlantSpec>(PLANTS.map((p) => [p.id, p]));

function detectConstraints(profile: ParcelProfile): string[] {
  const out: string[] = [];
  if (profile.soil.ph != null) {
    if (profile.soil.ph < 6.0) out.push(`Sol acide (pH ${profile.soil.ph})`);
    else if (profile.soil.ph > 7.8) out.push(`Sol basique / calcaire (pH ${profile.soil.ph})`);
  }
  if (profile.soil.drainage.hydromorphic) out.push("Sol hydromorphe (excès d'eau possible)");
  if ((profile.soil.depth_and_stoniness.coarse_fragments_pct ?? 0) > 20) {
    out.push(`Forte pierrosité (${profile.soil.depth_and_stoniness.coarse_fragments_pct}%)`);
  }
  if ((profile.climate.evapotranspiration.summer_deficit_mm ?? 0) > 200) {
    out.push(`Déficit hydrique estival marqué (${profile.climate.evapotranspiration.summer_deficit_mm} mm)`);
  }
  if ((profile.climate.frost.frost_days_per_year ?? 0) > 40) {
    out.push(`Hivers gélifs (${profile.climate.frost.frost_days_per_year} j/an)`);
  }
  if ((profile.relief_and_environment.slope_pct ?? 0) > 6) {
    out.push(`Pente sensible à l'érosion (${profile.relief_and_environment.slope_pct}%)`);
  }
  if (profile.history.previous_crop.label) {
    out.push(`Précédent cultural : ${profile.history.previous_crop.label}`);
  }
  return out;
}

function areIncompatible(a: PlantSpec, b: PlantSpec): boolean {
  return (
    a.incompatible_ids.includes(b.id) ||
    b.incompatible_ids.includes(a.id) ||
    a.incompatible_families.includes(b.botanical_family) ||
    b.incompatible_families.includes(a.botanical_family)
  );
}

function scoreSynergies(specs: PlantSpec[]): {
  niche_complementarity: number;
  nitrogen_facilitation: number;
  pest_protection: number;
  resilience: number;
} {
  const rootDepths = new Set(specs.map((s) => s.root_depth));
  const habits = new Set(specs.map((s) => s.habit));
  const niche = Math.min(100, 45 + (rootDepths.size - 1) * 28 + (habits.size - 1) * 20);

  const hasFixer = specs.some((s) => s.nitrogen_fixer);
  const hasDemanding = specs.some((s) => s.nitrogen_demand !== "faible");
  const nitrogen = hasFixer && hasDemanding ? 100 : hasFixer ? 75 : 30;

  const hasPushPull = specs.some((s) => s.push_pull_role !== null);
  const families = new Set(specs.map((s) => s.botanical_family));
  const pest = Math.min(100, 40 + (families.size - 1) * 25 + (hasPushPull ? 30 : 0));

  const droughtLevels = new Set(specs.map((s) => s.drought_tolerance));
  const resilience = Math.min(100, 55 + (droughtLevels.size - 1) * 20 + (specs.some((s) => s.drought_tolerance === "elevee") ? 20 : 0));

  return {
    niche_complementarity: niche,
    nitrogen_facilitation: nitrogen,
    pest_protection: pest,
    resilience,
  };
}

function objectiveBoost(
  specs: PlantSpec[],
  synergy: ReturnType<typeof scoreSynergies>,
  objective: RecommendationObjective,
): number {
  const isMarketGarden = specs.every((s) =>
    ["legume_fruit", "legume_racine", "legume_feuille", "aromatique", "legumineuse", "couvert"].includes(s.category),
  );
  const isFieldCrop = specs.some((s) => ["cereale", "oleagineux"].includes(s.category));

  switch (objective) {
    case "resilience_secheresse":
      return synergy.resilience * 0.25 + (specs.every((s) => s.drought_tolerance !== "faible") ? 10 : -10);
    case "zero_intrant":
      return synergy.nitrogen_facilitation * 0.25 + synergy.pest_protection * 0.2;
    case "maraichage":
      return isMarketGarden ? 22 : isFieldCrop ? -20 : 0;
    case "rendement":
    default:
      return synergy.niche_complementarity * 0.2 + synergy.nitrogen_facilitation * 0.15;
  }
}

/**
 * Programme 2 (Moteur de recommandation) :
 * Prend le `parcel_profile.json` issu de `Soildata/` et retourne le classement
 * des cultures et le Top 3 des associations mixtes adaptées.
 */
export function recommendCrops(
  profile: ParcelProfile,
  objective: RecommendationObjective = "rendement",
): RecommendationResult {
  const cropScores: CropScore[] = PLANTS.map((p) => scorePlant(p, profile)).sort((a, b) => b.score - a.score);
  const scoreById = new Map<string, CropScore>(cropScores.map((c) => [c.id, c]));

  const assocRecs: AssociationRecommendation[] = [];

  for (const rule of ASSOCIATIONS) {
    const specs = rule.species_ids.map((id) => PLANT_BY_ID.get(id)).filter((x): x is PlantSpec => Boolean(x));
    if (specs.length < 2) continue;

    // Vérifier qu'aucune paire n'est incompatible
    let hasConflict = false;
    for (let i = 0; i < specs.length; i++) {
      for (let j = i + 1; j < specs.length; j++) {
        if (areIncompatible(specs[i], specs[j])) hasConflict = true;
      }
    }
    if (hasConflict) continue;

    const indivScores = specs.map((s) => scoreById.get(s.id)!);
    const meanSuitability = indivScores.reduce((acc, s) => acc + s.score, 0) / indivScores.length;
    const minMemberScore = Math.min(...indivScores.map((s) => s.score));
    const synergy = scoreSynergies(specs);
    const meanSynergy =
      (synergy.niche_complementarity + synergy.nitrogen_facilitation + synergy.pest_protection + synergy.resilience) / 4;

    const boost = objectiveBoost(specs, synergy, objective);

    // Cohérence avec la taille de la parcelle (grandes cultures vs maraîchage)
    const areaHa = profile.parcel.surface_ha;
    const isMarketGarden = specs.every((s) =>
      ["legume_fruit", "legume_racine", "legume_feuille", "aromatique", "legumineuse", "couvert"].includes(s.category),
    );
    let areaAdjustment = 0;
    if (areaHa != null && areaHa >= 2 && isMarketGarden && objective !== "maraichage") {
      areaAdjustment = -28;
    } else if (areaHa != null && areaHa < 0.3 && isMarketGarden) {
      areaAdjustment = 10;
    }

    let finalScore = Math.max(
      0,
      Math.min(100, Math.round(meanSuitability * 0.6 + meanSynergy * 0.25 + boost + areaAdjustment)),
    );

    const warnings = [...new Set(indivScores.flatMap((s) => s.warnings))];
    if (minMemberScore < 35) {
      finalScore = Math.min(finalScore, minMemberScore + 10);
      warnings.unshift("Espèce limitante dans l'association sur ce terrain");
    }
    const sowingMonths = [...new Set(specs.flatMap((s) => s.sowing_months))].sort((a, b) => a - b);
    const harvestMonths = [...new Set(specs.flatMap((s) => s.harvest_months))].sort((a, b) => a - b);

    assocRecs.push({
      id: rule.id,
      name: rule.name,
      score: finalScore,
      estimated_ler: rule.estimated_ler,
      species: specs.map((s, idx) => ({
        id: s.id,
        common_name: s.common_name,
        role: rule.roles[s.id] ?? s.category,
        individual_score: indivScores[idx].score,
      })),
      synergy_breakdown: synergy,
      layout_suggestion: rule.layout_suggestion,
      calendar: {
        sowing_months: sowingMonths,
        harvest_months: harvestMonths,
      },
      reasons: rule.reasons,
      warnings,
      sources: rule.sources,
    });
  }

  assocRecs.sort((a, b) => b.score - a.score);

  return {
    parcel_id: profile.parcel.id_parc ?? null,
    generated_at: new Date().toISOString(),
    objective,
    site_constraints: detectConstraints(profile),
    top_crops: cropScores.slice(0, 8),
    top_associations: assocRecs.slice(0, 3),
  };
}
