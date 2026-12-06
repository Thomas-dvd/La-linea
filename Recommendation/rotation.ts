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

  const prevCropLabel = profile.history.previous_crop.label?.toLowerCase() ?? "";
  let prevFamilies = new Set<string>();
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

  let prevSeason: RotationStep["seasonType"] | null = null;
  let prevAssocId: string | null = null;
  const usedIds = new Map<string, number>();
  const steps: RotationStep[] = [];

  for (let i = 0; i < horizonYears; i++) {
    let best: AssociationRecommendation | null = null;
    let bestScore = -Infinity;

    for (const assoc of candidates) {
      const specs = getAssocSpecs(assoc);
      const season = classifySeason(specs);

      let score = assoc.score;

      // Ne jamais répéter la même association deux ans de suite
      if (assoc.id === prevAssocId) score -= 50;

      // Pénalité si déjà utilisée récemment (délai de retour >= 3 ans idéalement)
      const lastUsedAt = usedIds.get(assoc.id);
      if (lastUsedAt != null) {
        const gap = i - lastUsedAt;
        if (gap < 3) score -= 28;
        else if (gap < 4) score -= 10;
      }

      // Coupure sanitaire : pénalise la répétition de la famille principale
      const domFam = dominantFamily(specs);
      if (prevFamilies.has(domFam)) {
        score -= 18;
      } else {
        score += 10;
      }

      // Alternance de période de semis (Hiver <-> Printemps/Été) pour casser la flore adventice
      if (prevSeason && season !== prevSeason) {
        score += 12;
      }

      // Bonus légumineuse pour l'autonomie en azote sur la rotation
      if (specs.some((s) => s.nitrogen_fixer)) {
        score += 4;
      }

      if (score > bestScore) {
        bestScore = score;
        best = assoc;
      }
    }

    const chosen = best ?? candidates[0];
    if (!chosen) break;

    const specs = getAssocSpecs(chosen);
    const families = [...new Set(specs.map((s) => s.botanical_family))];
    const seasonType = classifySeason(specs);
    const domFam = dominantFamily(specs);
    const breaksFamily = !prevFamilies.has(domFam);
    const alternatesSeason = prevSeason != null && seasonType !== prevSeason;
    const bcae7Compliant = chosen.id !== prevAssocId && (i === 0 || breaksFamily || alternatesSeason);

    const diseaseBreakNote = breaksFamily
      ? `Rupture de famille dominante (${domFam}) : limite les maladies telluriques et foliaires.`
      : `Présence d'une compagne d'une autre famille (${families.join(", ")}) atténuant le risque sanitaire.`;

    let weedBreakNote = `Maintien d'un couvert associé étouffant ; prévoir un faux-semis avant implantation.`;
    if (alternatesSeason) {
      weedBreakNote = `Alternance ${prevSeason} → ${seasonType} : perturbe fortement le stock semencier des adventices.`;
    } else if (i === 0) {
      weedBreakNote = `Couvert multi-espèces (${seasonType}) limitant la levée des adventices dès l'implantation.`;
    }

    steps.push({
      yearIndex: i + 1,
      campaignLabel: `${startYear + i}–${startYear + i + 1}`,
      association: chosen,
      seasonType,
      families,
      diseaseBreakNote,
      weedBreakNote,
      bcae7Compliant,
    });

    usedIds.set(chosen.id, i);
    prevAssocId = chosen.id;
    prevSeason = seasonType;
    prevFamilies = new Set(families);
  }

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
