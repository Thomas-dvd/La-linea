/**
 * Cœur du moteur : note chaque plante sur le profil de la parcelle (adéquation, contraintes,
 * incompatibilités) puis classe les associations du catalogue.
 */
import plantsData from "./data/plants.json";
import associationsData from "./data/associations.json";
import { scorePlant } from "./suitability";
import { rotationReturnPenalty } from "./rotation";
import type {
  AssociationRecommendation,
  AssociationRule,
  CropScore,
  ParcelProfile,
  PlantSpec,
  RecommendationObjective,
  RecommendationOptions,
  RecommendationResult,
} from "./types";

export const PLANTS = plantsData as PlantSpec[];
export const ASSOCIATIONS = associationsData as unknown as AssociationRule[];

const PLANT_BY_ID = new Map<string, PlantSpec>(PLANTS.map((p) => [p.id, p]));
const NICHE_ASSOCIATION_IDS = new Set(["chanvre_trefle_blanc", "cameline_lentille"]);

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

export function areIncompatible(a: PlantSpec, b: PlantSpec): boolean {
  if (a.incompatible_ids.includes(b.id) || b.incompatible_ids.includes(a.id)) return true;
  // `incompatible_families` contenant la propre famille de l'espèce (ex. Fabacées → Fabacées)
  // est une règle de rotation (pas deux légumineuses de suite : Aphanomyces, sclérotinia),
  // pas une règle de co-culture : féverole + trèfle (colza associé, Terres Inovia),
  // lotier + trèfle (prairies multi-espèces) ou aubergine + poivron se cultivent ensemble.
  // On ne l'applique donc qu'entre familles différentes.
  if (a.botanical_family === b.botanical_family) return false;
  return a.incompatible_families.includes(b.botanical_family) || b.incompatible_families.includes(a.botanical_family);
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
  // Complémentarité azotée : fixatrice + espèce exigeante (transfert d'azote) > fixatrice seule > aucune
  let nitrogen = 30;
  if (hasFixer) nitrogen = hasDemanding ? 100 : 75;

  const hasPushPull = specs.some((s) => s.push_pull_role !== null);
  const families = new Set(specs.map((s) => s.botanical_family));
  const pest = Math.min(100, 40 + (families.size - 1) * 25 + (hasPushPull ? 30 : 0));

  const droughtLevels = new Set(specs.map((s) => s.drought_tolerance));
  const resilience = Math.min(
    100,
    55 + (droughtLevels.size - 1) * 20 + (specs.some((s) => s.drought_tolerance === "elevee") ? 20 : 0),
  );

  return {
    niche_complementarity: niche,
    nitrogen_facilitation: nitrogen,
    pest_protection: pest,
    resilience,
  };
}

function computeWeightedSynergy(
  synergy: ReturnType<typeof scoreSynergies>,
  lerMid: number,
  objective: RecommendationObjective,
): number {
  const lerScore = Math.max(0, Math.min(100, ((lerMid - 1.05) / 0.35) * 100));
  switch (objective) {
    case "resilience_secheresse":
      return 0.45 * synergy.resilience + 0.25 * synergy.niche_complementarity + 0.15 * synergy.nitrogen_facilitation + 0.15 * lerScore;
    case "zero_intrant":
      return 0.4 * synergy.nitrogen_facilitation + 0.35 * synergy.pest_protection + 0.15 * synergy.niche_complementarity + 0.1 * lerScore;
    case "maraichage":
      return 0.3 * synergy.pest_protection + 0.3 * synergy.niche_complementarity + 0.2 * synergy.nitrogen_facilitation + 0.2 * lerScore;
    case "rendement":
    default:
      return 0.3 * synergy.niche_complementarity + 0.25 * synergy.nitrogen_facilitation + 0.15 * synergy.pest_protection + 0.3 * lerScore;
  }
}

/** Contexte de la parcelle et de la demande, partagé par la notation de chaque association. */
interface AssociationContext {
  objective: RecommendationObjective;
  irrigated: boolean;
  includeNiche: boolean;
  areaHa: number | null | undefined;
  slopePct: number;
  isHydromorphic: boolean;
  summerDeficit: number;
  profile: ParcelProfile;
}

/** Association notée, avec les valeurs brutes qui servent à départager les ex æquo. */
interface ScoredAssociation {
  rec: AssociationRecommendation;
  rawScore: number;
  meanSuitability: number;
}

/** Vrai si au moins une paire d'espèces de l'association est incompatible. */
function hasIncompatiblePair(specs: PlantSpec[]): boolean {
  let hasConflict = false;
  for (let i = 0; i < specs.length; i++) {
    for (let j = i + 1; j < specs.length; j++) {
      if (areIncompatible(specs[i], specs[j])) hasConflict = true;
    }
  }
  return hasConflict;
}

/** Typologie d'une association : maraîchère, couvert/fourrage pur, interculture. */
interface AssociationTypology {
  isInterculture: boolean;
  isPureCoverOrForage: boolean;
  isMarketGardenAssoc: boolean;
}

/** Classe l'association selon les catégories de ses espèces et son `kind` du catalogue. */
function classifyAssociation(specs: PlantSpec[], rule: AssociationRule): AssociationTypology {
  const hasVegetable = specs.some((s) => ["legume_fruit", "legume_racine", "legume_feuille"].includes(s.category));
  const hasFieldCerealOrOilseed = specs.some((s) => ["cereale", "oleagineux"].includes(s.category) && s.id !== "mais");
  // Couvert d'interculture (non récolté) : déclaré par `kind` dans associations.json
  const isInterculture = rule.kind === "interculture";
  const isPureCoverOrForage = specs.every((s) => s.category === "couvert") || isInterculture;
  const isMarketGardenAssoc = hasVegetable && !hasFieldCerealOrOilseed;
  return { isInterculture, isPureCoverOrForage, isMarketGardenAssoc };
}

/**
 * Ajustements hors objectif « maraîchage » : taille de la parcelle pour les associations
 * maraîchères, puis couverts selon le rendement visé, la pente et l'hydromorphie.
 * Les opérations sont appliquées dans le même ordre qu'avant le découpage.
 */
function applyFieldAdjustments(rawScore: number, typo: AssociationTypology, ctx: AssociationContext): number {
  const { objective, areaHa, slopePct, isHydromorphic } = ctx;
  const { isInterculture, isPureCoverOrForage, isMarketGardenAssoc } = typo;
  let score = rawScore;
  if (areaHa != null && areaHa >= 2 && isMarketGardenAssoc) {
    score -= 35;
  } else if (areaHa != null && areaHa < 0.35 && isMarketGardenAssoc) {
    score += 6;
  }

  if (objective === "rendement" && isInterculture) {
    // Un couvert d'interculture ne produit aucune récolte : il ne peut pas être une réponse
    // « rendement ». Forte pénalité pour qu'il ne passe jamais devant une culture de rente.
    score -= 25;
  } else if (objective === "rendement" && (areaHa == null || areaHa >= 2) && slopePct < 6 && !isHydromorphic) {
    if (isPureCoverOrForage) score -= 5;
  }
  if (isPureCoverOrForage && (slopePct >= 8 || isHydromorphic)) {
    score += 4;
  }
  return score;
}

/**
 * Ajustements liés à la typologie de l'association selon l'objectif : en maraîchage, seules
 * les associations maraîchères restent bien placées ; sinon voir `applyFieldAdjustments`.
 */
function applyTypologyAdjustments(
  rawScore: number,
  specs: PlantSpec[],
  rule: AssociationRule,
  ctx: AssociationContext,
): number {
  const typo = classifyAssociation(specs, rule);
  if (ctx.objective === "maraichage") {
    return typo.isMarketGardenAssoc ? rawScore : rawScore - 35;
  }
  return applyFieldAdjustments(rawScore, typo, ctx);
}

/** Pénalité « résilience sécheresse » : espèce d'été gourmande en eau, sans irrigation, en été sec. */
function applyDroughtPenalty(rawScore: number, specs: PlantSpec[], ctx: AssociationContext): number {
  if (ctx.objective === "resilience_secheresse" && !ctx.irrigated && ctx.summerDeficit > 200) {
    const hasWaterDemandingSummer = specs.some((s) => s.season === "ete" && s.drought_tolerance === "faible");
    if (hasWaterDemandingSummer) return rawScore - 18;
  }
  return rawScore;
}

/** Compagne gélive (détruite par le gel) ou couvert sous la culture : ni récoltée ni irriguée pour elle-même. */
function especeDeService(rule: AssociationRule, spec: PlantSpec): boolean {
  const role = (rule.roles[spec.id] ?? "").toLowerCase();
  return role.includes("gélive") || spec.category === "couvert";
}

/** Fiche de recommandation d'une association (espèces, calendrier, irrigation, alertes). */
function buildAssociationRecommendation(
  rule: AssociationRule,
  specs: PlantSpec[],
  indivScores: CropScore[],
  synergy: ReturnType<typeof scoreSynergies>,
  finalScore: number,
  warnings: string[],
): AssociationRecommendation {
  const sowingMonths = [...new Set(specs.flatMap((s) => s.sowing_months))].sort((a, b) => a - b);
  const harvestMonths = [...new Set(specs.flatMap((s) => s.harvest_months))].sort((a, b) => a - b);

  // Besoin en eau des seules espèces récoltées : une compagne gélive ou un couvert sous la culture n'est
  // pas irrigué pour lui-même (colza associé du Nord : 154 mm venaient du trèfle blanc, 0 du colza).
  const recoltees = indivScores.filter((_, i) => !especeDeService(rule, specs[i]));
  const waterNeeds = (recoltees.length > 0 ? recoltees : indivScores)
    .map((s) => s.water_balance?.irrigation_needed_mm)
    .filter((v): v is number => v != null);
  const assocIrrigationMm = waterNeeds.length > 0 ? Math.max(...waterNeeds) : null;

  return {
    id: rule.id,
    name: rule.name,
    score: finalScore,
    estimated_ler: rule.estimated_ler,
    ler_source: rule.ler_source,
    irrigation_needed_mm: assocIrrigationMm,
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
  };
}

/**
 * Note une association du catalogue sur la parcelle. Renvoie `null` si elle est écartée
 * (moins de deux espèces connues, paire incompatible, ou filière de niche non demandée).
 */
function scoreAssociation(
  rule: AssociationRule,
  scoreById: Map<string, CropScore>,
  ctx: AssociationContext,
): ScoredAssociation | null {
  const specs = rule.species_ids.map((id) => PLANT_BY_ID.get(id)).filter((x): x is PlantSpec => Boolean(x));
  if (specs.length < 2) return null;

  // Vérifier qu'aucune paire n'est incompatible
  if (hasIncompatiblePair(specs)) return null;

  const indivScores = specs.map((s) => scoreById.get(s.id)!);
  const meanSuitability = indivScores.reduce((acc, s) => acc + s.score, 0) / indivScores.length;
  const minMemberScore = Math.min(...indivScores.map((s) => s.score));

  const assocSuitability = 0.65 * meanSuitability + 0.35 * minMemberScore;
  const synergy = scoreSynergies(specs);
  const lerMid = (rule.estimated_ler.min + rule.estimated_ler.max) / 2;
  const weightedSynergy = computeWeightedSynergy(synergy, lerMid, ctx.objective);

  // Le LER est déjà pris en compte une fois, via `lerScore` dans `computeWeightedSynergy`
  // (30 % de la synergie en « rendement »). L'ancien bonus « + min(10, (LER − 1) × 20) »
  // reprenait le même `lerMid` : il a été retiré pour ne pas le compter deux fois.
  let rawScore = 0.74 * assocSuitability + 0.26 * weightedSynergy;

  // Typologie stricte des associations
  rawScore = applyTypologyAdjustments(rawScore, specs, rule, ctx);
  rawScore = applyDroughtPenalty(rawScore, specs, ctx);

  // Délais de retour (même espèce, légumineuses, pailles après maïs) lus dans l'historique RPG.
  // Les scores individuels permettent de ne pas recompter ce que la règle de famille du précédent
  // (`suitability.ts`) a déjà retiré pour la même campagne.
  const rot = rotationReturnPenalty(
    specs.map((s) => s.id),
    ctx.profile,
    indivScores.map((s) => s.score),
  );
  rawScore -= rot.penalty;

  const isNiche = NICHE_ASSOCIATION_IDS.has(rule.id);
  if (!ctx.includeNiche && isNiche) return null;

  // Le déficit hydrique d'une espèce de service n'est pas un besoin d'irrigation de l'association
  const memberWarnings = indivScores.flatMap((s, i) =>
    especeDeService(rule, specs[i]) ? s.warnings.filter((w) => !w.startsWith("Déficit hydrique FAO-56")) : s.warnings,
  );
  const warnings = [...new Set([...rot.warnings, ...memberWarnings])];
  if (isNiche) {
    warnings.push("Filière de niche : sécuriser le débouché (contrat, collecte locale) avant de semer");
  }

  // Résumé en tête des alertes : une association d'été qui ne mûrit qu'avec une variété très
  // précoce, ou qui ne tient qu'avec de l'irrigation, doit le dire avant tout le reste.
  const memberWarns = indivScores.flatMap((s) => s.warnings);
  if (memberWarns.some((w) => w.startsWith("Possible seulement avec irrigation"))) {
    warnings.unshift("Association possible seulement avec irrigation sur ce terrain");
  }
  if (memberWarns.some((w) => w.startsWith("Somme de températures insuffisante"))) {
    warnings.unshift("Saison trop fraîche : une espèce n'arrive pas à maturité en année moyenne");
  } else if (memberWarns.some((w) => w.startsWith("Possible seulement avec une variété très précoce"))) {
    warnings.unshift("Possible seulement avec des variétés très précoces");
  }

  if (minMemberScore <= 42) {
    rawScore = Math.min(rawScore, minMemberScore + 8);
    warnings.unshift("Espèce limitante dans l'association sur ce terrain");
  }

  rawScore = Math.max(0, Math.min(100, rawScore));
  const finalScore = Math.round(rawScore);

  return {
    rawScore,
    meanSuitability,
    rec: buildAssociationRecommendation(rule, specs, indivScores, synergy, finalScore, warnings),
  };
}

/** Ordre de classement : score arrondi, puis score brut, puis adéquation moyenne, puis identifiant. */
function compareScoredAssociations(a: ScoredAssociation, b: ScoredAssociation): number {
  if (b.rec.score !== a.rec.score) return b.rec.score - a.rec.score;
  if (b.rawScore !== a.rawScore) return b.rawScore - a.rawScore;
  if (b.meanSuitability !== a.meanSuitability) return b.meanSuitability - a.meanSuitability;
  return a.rec.id.localeCompare(b.rec.id);
}

/**
 * Liste « cultures individuelles adaptées » (`top_crops`, tableau du rapport PDF) : seulement des
 * cultures qu'un agriculteur sème pour les récolter seules, selon l'objectif. Sans ce filtre, les
 * couverts (vesce, trèfle incarnat, phacélie), les plantes compagnes (bourrache, œillet d'Inde) et la
 * mâche, peu exigeants pour le modèle EcoCrop, arrivaient en tête dans toutes les régions.
 * - hors maraîchage : grandes cultures (céréales, oléagineux, légumineuses à graines), pomme de terre
 *   et betterave de plein champ, fourragères semées en pur (prairie temporaire, luzerne) ;
 * - maraîchage : légumes seulement.
 * Les couverts et les compagnes restent notés et servent toujours aux associations.
 */
const FIELD_CROP_CATEGORIES = new Set(["cereale", "oleagineux", "legumineuse"]);
const FIELD_SCALE_ROOT_CROPS = new Set(["pomme_de_terre", "betterave"]);
const FORAGE_CROP_IDS = new Set(["luzerne", "ray_grass", "dactyle", "trefle_violet", "sainfoin"]);
const VEGETABLE_CATEGORIES = new Set(["legume_fruit", "legume_racine", "legume_feuille"]);
/** Débouché de niche (contrat de collecte à sécuriser), comme les associations de `NICHE_ASSOCIATION_IDS`. */
const NICHE_CROP_IDS = new Set(["chanvre", "cameline", "quinoa"]);

export function isListedCrop(crop: CropScore, objective: RecommendationObjective, includeNiche: boolean): boolean {
  if (objective === "maraichage") return VEGETABLE_CATEGORIES.has(crop.category);
  if (NICHE_CROP_IDS.has(crop.id) && !includeNiche) return false;
  return FIELD_CROP_CATEGORIES.has(crop.category) || FIELD_SCALE_ROOT_CROPS.has(crop.id) || FORAGE_CROP_IDS.has(crop.id);
}

/** pH saisi sur le terrain, s'il est valide et doit remplacer celui du profil ; sinon `null`. */
function validPhOverride(options: RecommendationOptions): number | null {
  return options.phOverride != null && Number.isFinite(options.phOverride) ? options.phOverride : null;
}

/**
 * Programme 2 (Moteur de recommandation) :
 * Prend le `parcel_profile.json` issu de `Soildata/` et retourne le classement
 * des cultures et les associations mixtes adaptées (jusqu'à 9, de la meilleure à la moins bonne).
 */
export function recommendCrops(
  rawProfile: ParcelProfile,
  objective: RecommendationObjective = "rendement",
  options: RecommendationOptions = {},
): RecommendationResult {
  const irrigated = Boolean(options.irrigated);
  const phOverride = validPhOverride(options);
  const profile: ParcelProfile =
    phOverride == null ? rawProfile : { ...rawProfile, soil: { ...rawProfile.soil, ph: phOverride } };

  const cropScores: CropScore[] = PLANTS.map((p) => scorePlant(p, profile, { irrigated })).sort(
    (a, b) => b.score - a.score,
  );
  const scoreById = new Map<string, CropScore>(cropScores.map((c) => [c.id, c]));

  const ctx: AssociationContext = {
    objective,
    irrigated,
    includeNiche: Boolean(options.includeNiche),
    areaHa: profile.parcel.surface_ha,
    slopePct: profile.relief_and_environment.slope_pct ?? 0,
    isHydromorphic: Boolean(profile.soil.drainage.hydromorphic),
    summerDeficit: profile.climate.evapotranspiration.summer_deficit_mm ?? 0,
    profile,
  };

  const scoredList: ScoredAssociation[] = [];
  for (const rule of ASSOCIATIONS) {
    const scored = scoreAssociation(rule, scoreById, ctx);
    if (scored) scoredList.push(scored);
  }
  scoredList.sort(compareScoredAssociations);

  const constraints = detectConstraints(profile);
  if (irrigated) constraints.push("Irrigation disponible");
  if (phOverride != null) {
    constraints.push(`pH terrain saisi (${phOverride})`);
  }

  return {
    parcel_id: profile.parcel.id_parc ?? null,
    generated_at: new Date().toISOString(),
    objective,
    site_constraints: constraints,
    top_crops: cropScores.filter((c) => isListedCrop(c, objective, ctx.includeNiche)).slice(0, 8),
    top_associations: scoredList.slice(0, 9).map((x) => x.rec),
  };
}
