/**
 * Rotation pluriannuelle (3 à 5 ans) construite à partir des associations recommandées, en alternant
 * les familles botaniques (coupure des maladies et des adventices) pour respecter la BCAE 7.
 */
import { PLANTS } from "./matcher";
import type {
  AssociationRecommendation,
  ParcelProfile,
  PlantSpec,
  RecommendationResult,
} from "./types";

const PLANT_BY_ID = new Map<string, PlantSpec>(PLANTS.map((p) => [p.id, p]));

export interface RotationStep {
  yearIndex: number;
  campaignLabel: string;
  association: AssociationRecommendation;
  seasonType: "Hiver" | "Printemps / Été" | "Pérenne / Couvert";
  families: string[];
  diseaseBreakNote: string;
  weedBreakNote: string;
  bcae7Compliant: boolean;
}

export interface RotationPlan {
  horizonYears: 3 | 4 | 5;
  steps: RotationStep[];
  bcae7GlobalCompliant: boolean;
  bcae7Summary: string;
  sanitaryBreakScore: number;
  weedBreakScore: number;
  distinctFamiliesCount: number;
}

function getAssocSpecs(assoc: AssociationRecommendation): PlantSpec[] {
  return assoc.species
    .map((s) => PLANT_BY_ID.get(s.id))
    .filter((p): p is PlantSpec => Boolean(p));
}

function classifySeason(specs: PlantSpec[]): RotationStep["seasonType"] {
  const seasons = specs.map((s) => s.season);
  if (seasons.includes("hiver")) return "Hiver";
  if (seasons.includes("ete") || seasons.includes("printemps")) return "Printemps / Été";
  return "Pérenne / Couvert";
}

function dominantFamily(specs: PlantSpec[]): string {
  return specs[0]?.botanical_family ?? "Autre";
}

/** Famille botanique du précédent cultural, déduite de son libellé RPG (ensemble vide si inconnue). */
function familiesFromPreviousCrop(profile: ParcelProfile): Set<string> {
  const prevCropLabel = profile.history.previous_crop.label?.toLowerCase() ?? "";
  const prevFamilies = new Set<string>();
  if (
    prevCropLabel.includes("blé") ||
    prevCropLabel.includes("orge") ||
    prevCropLabel.includes("maïs") ||
    prevCropLabel.includes("avoine")
  ) {
    prevFamilies.add("Poaceae");
  } else if (prevCropLabel.includes("colza")) {
    prevFamilies.add("Brassicaceae");
  } else if (
    prevCropLabel.includes("pois") ||
    prevCropLabel.includes("féverole") ||
    prevCropLabel.includes("soja") ||
    prevCropLabel.includes("luzerne")
  ) {
    prevFamilies.add("Fabaceae");
  }
  return prevFamilies;
}

/** État de la rotation au fil des campagnes : ce qui a été semé l'année précédente et avant. */
interface RotationState {
  prevFamilies: Set<string>;
  prevSeason: RotationStep["seasonType"] | null;
  prevAssocId: string | null;
  /** Dernière année (index) d'utilisation de chaque association. */
  usedIds: Map<string, number>;
}

/** Pénalité de délai de retour : une association revient idéalement après 3 ans au moins. */
function returnDelayPenalty(assocId: string, yearIndex: number, state: RotationState): number {
  const lastUsedAt = state.usedIds.get(assocId);
  if (lastUsedAt == null) return 0;
  const gap = yearIndex - lastUsedAt;
  if (gap < 3) return 28;
  if (gap < 4) return 10;
  return 0;
}

/**
 * Note d'une association candidate pour l'année `yearIndex` : score agronomique, corrigé
 * par la répétition, le délai de retour, la coupure de famille, l'alternance de saison et
 * la présence d'une légumineuse. Les termes sont ajoutés dans l'ordre d'origine.
 */
function scoreRotationCandidate(assoc: AssociationRecommendation, yearIndex: number, state: RotationState): number {
  const specs = getAssocSpecs(assoc);
  const season = classifySeason(specs);

  let score = assoc.score;

  // Ne jamais répéter la même association deux ans de suite
  if (assoc.id === state.prevAssocId) score -= 50;

  // Pénalité si déjà utilisée récemment (délai de retour >= 3 ans idéalement)
  score -= returnDelayPenalty(assoc.id, yearIndex, state);

  // Coupure sanitaire : pénalise la répétition de la famille principale
  if (state.prevFamilies.has(dominantFamily(specs))) {
    score -= 18;
  } else {
    score += 10;
  }

  // Alternance de période de semis (Hiver <-> Printemps/Été) pour casser la flore adventice
  if (state.prevSeason && season !== state.prevSeason) {
    score += 12;
  }

  // Bonus légumineuse pour l'autonomie en azote sur la rotation
  if (specs.some((s) => s.nitrogen_fixer)) {
    score += 4;
  }
  return score;
}

/** Meilleure candidate pour l'année (la première en cas d'égalité), ou la première de la liste. */
function pickRotationCandidate(
  candidates: AssociationRecommendation[],
  yearIndex: number,
  state: RotationState,
): AssociationRecommendation | undefined {
  let best: AssociationRecommendation | null = null;
  let bestScore = -Infinity;
  for (const assoc of candidates) {
    const score = scoreRotationCandidate(assoc, yearIndex, state);
    if (score > bestScore) {
      bestScore = score;
      best = assoc;
    }
  }
  return best ?? candidates[0];
}

/** Étape de rotation pour l'association retenue : saison, familles, conformité BCAE 7 et notes. */
function buildRotationStep(
  chosen: AssociationRecommendation,
  yearIndex: number,
  startYear: number,
  state: RotationState,
): RotationStep {
  const { prevFamilies, prevSeason, prevAssocId } = state;
  const specs = getAssocSpecs(chosen);
  const families = [...new Set(specs.map((s) => s.botanical_family))];
  const seasonType = classifySeason(specs);
  const domFam = dominantFamily(specs);
  const breaksFamily = !prevFamilies.has(domFam);
  const alternatesSeason = prevSeason != null && seasonType !== prevSeason;
  const bcae7Compliant = chosen.id !== prevAssocId && (yearIndex === 0 || breaksFamily || alternatesSeason);

  const diseaseBreakNote = breaksFamily
    ? `Rupture de famille dominante (${domFam}) : limite les maladies telluriques et foliaires.`
    : `Présence d'une compagne d'une autre famille (${families.join(", ")}) atténuant le risque sanitaire.`;

  let weedBreakNote = `Maintien d'un couvert associé étouffant ; prévoir un faux-semis avant implantation.`;
  if (alternatesSeason) {
    weedBreakNote = `Alternance ${prevSeason} → ${seasonType} : perturbe fortement le stock semencier des adventices.`;
  } else if (yearIndex === 0) {
    weedBreakNote = `Couvert multi-espèces (${seasonType}) limitant la levée des adventices dès l'implantation.`;
  }

  return {
    yearIndex: yearIndex + 1,
    campaignLabel: `${startYear + yearIndex}–${startYear + yearIndex + 1}`,
    association: chosen,
    seasonType,
    families,
    diseaseBreakNote,
    weedBreakNote,
    bcae7Compliant,
  };
}

/** Indicateurs de synthèse du plan : coupures sanitaires, adventices et conformité BCAE 7. */
function summarizeRotation(steps: RotationStep[], horizonYears: RotationPlan["horizonYears"]): RotationPlan {
  const allFamilies = new Set(steps.flatMap((s) => s.families));
  const distinctMainAssocs = new Set(steps.map((s) => s.association.id)).size;

  let familyBreaks = 0;
  let seasonAlternations = 0;
  for (let i = 1; i < steps.length; i++) {
    const prevF = steps[i - 1].families[0];
    const currF = steps[i].families[0];
    if (prevF !== currF) familyBreaks++;
    if (steps[i - 1].seasonType !== steps[i].seasonType) seasonAlternations++;
  }

  const transitions = Math.max(1, steps.length - 1);
  const sanitaryBreakScore = Math.min(
    100,
    Math.round(55 + (familyBreaks / transitions) * 35 + Math.min(10, allFamilies.size * 2.5)),
  );
  const weedBreakScore = Math.min(
    100,
    Math.round(50 + (seasonAlternations / transitions) * 40 + (distinctMainAssocs >= 3 ? 10 : 0)),
  );

  const bcae7GlobalCompliant =
    steps.every((s) => s.bcae7Compliant) && distinctMainAssocs >= Math.min(2, steps.length);

  const bcae7Summary = bcae7GlobalCompliant
    ? `Conforme BCAE 7 : changement de culture principale chaque année et ${allFamilies.size} familles botaniques distinctes sur ${horizonYears} campagnes.`
    : `Vigilance BCAE 7 : diversifier davantage la culture principale entre deux campagnes consécutives.`;

  return {
    horizonYears,
    steps,
    bcae7GlobalCompliant,
    bcae7Summary,
    sanitaryBreakScore,
    weedBreakScore,
    distinctFamiliesCount: allFamilies.size,
  };
}

/**
 * Construit un plan de rotation pluriannuel (3 à 5 ans) d'associations mixtes
 * en maximisant la coupure des maladies/adventices et la conformité BCAE 7.
 */
export function buildMultiYearRotation(
  profile: ParcelProfile,
  recommendations: RecommendationResult,
  horizonYears: 3 | 4 | 5 = 4,
): RotationPlan {
  const candidates = recommendations.top_associations.slice(0, 12);
  const startYear = new Date().getFullYear();

  const state: RotationState = {
    prevFamilies: familiesFromPreviousCrop(profile),
    prevSeason: null,
    prevAssocId: null,
    usedIds: new Map<string, number>(),
  };
  const steps: RotationStep[] = [];

  for (let i = 0; i < horizonYears; i++) {
    const chosen = pickRotationCandidate(candidates, i, state);
    if (!chosen) break;

    const step = buildRotationStep(chosen, i, startYear, state);
    steps.push(step);

    state.usedIds.set(chosen.id, i);
    state.prevAssocId = chosen.id;
    state.prevSeason = step.seasonType;
    state.prevFamilies = new Set(step.families);
  }

  return summarizeRotation(steps, horizonYears);
}
