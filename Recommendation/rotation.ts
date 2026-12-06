/**
 * Rotation pluriannuelle (3 à 5 ans) construite à partir des associations recommandées, en alternant
 * les familles botaniques (coupure des maladies et des adventices), en respectant les délais de
 * retour des espèces sensibles et la BCAE 7.
 *
 * Sources :
 * - Terres Inovia, guide de culture féverole (2019, 2025) : délai minimum de 6 ans entre deux
 *   féveroles, en comptant la féverole cultivée en association ou en couvert d'interculture.
 * - Terres Inovia (relayé par Terre-net) : retour d'un pois ou d'une féverole tous les 5 à 6 ans,
 *   5 à 6 ans entre deux légumineuses à graines (maladies racinaires communes). Pour le pois, le
 *   pathogène principal est Aphanomyces euteiches (pourriture racinaire, très persistant au sol).
 * - Terres Inovia, colza : retour au plus une année sur trois (hernie, sclérotinia, phoma).
 * - Arvalis : blé sur blé (piétin-échaudage), céréale à paille après maïs grain (fusariose sur épi,
 *   mycotoxine DON, grille de risque DON Arvalis), fréquence des pailles dans la rotation (piétin-verse).
 * - BCAE 7 (conditionnalité PAC, fiches techniques Telepac 2025 et 2026 « BCAE 7 rotation ») :
 *   sur chaque parcelle de terre arable, au moins deux cultures principales différentes sur quatre
 *   ans, contrôlé à la parcelle depuis 2025 ; critère de 35 % de rotation à l'échelle de
 *   l'exploitation (non évaluable à la parcelle) ; option « diversification » possible depuis 2025.
 */
import plantsData from "./data/plants.json";
import type {
  AssociationRecommendation,
  ParcelProfile,
  PlantSpec,
  RecommendationResult,
} from "./types";

// Import direct des données (et non depuis matcher.ts) : le matcher peut ainsi importer
// `rotationReturnPenalty` sans dépendance circulaire.
const PLANT_BY_ID = new Map<string, PlantSpec>((plantsData as PlantSpec[]).map((p) => [p.id, p]));

/* ------------------------------------------------------------------------------------------------
 * Délais de retour et pénalité de rotation
 * ---------------------------------------------------------------------------------------------- */

/** Céréales à paille (piétin-verse, piétin-échaudage, fusariose). */
const STRAW_CEREALS = new Set(["ble_tendre", "ble_dur", "orge", "avoine", "seigle", "triticale", "epeautre"]);
/** Précédents à fort risque fusariose pour une paille qui suit (Arvalis, grille de risque DON). */
const FUSARIUM_PRECEDENTS = new Set(["mais", "sorgho"]);
/** Légumineuses à graines (Terres Inovia : 5 à 6 ans entre deux légumineuses de rente). */
const GRAIN_LEGUMES = new Set(["pois", "feverole", "lentille", "pois_chiche", "lupin_blanc", "soja", "haricot"]);
const GRAIN_LEGUME_MIN_GAP_YEARS = 5;

/**
 * Délai de retour minimal d'une même espèce, en années (5 = au plus une année sur cinq).
 * Sources en tête de fichier.
 */
const MIN_RETURN_GAP_YEARS: Record<string, { years: number; reason: string }> = {
  feverole: { years: 6, reason: "maladies racinaires et fusarioses ; Terres Inovia : 6 ans minimum entre deux féveroles" },
  pois: { years: 5, reason: "Aphanomyces euteiches ; Terres Inovia : retour tous les 5 à 6 ans" },
  colza: { years: 3, reason: "hernie, sclérotinia, phoma ; Terres Inovia : au plus une année sur trois" },
};

/**
 * Points retirés au score d'association (sur 100). Ce sont des paramètres de calibrage du moteur,
 * pas des données agronomiques : ils traduisent les délais sourcés ci-dessus en ordre de classement.
 * Ils s'ajoutent au facteur de rotation de `suitability.ts`, qui ne regarde que la famille du
 * précédent et les familles sensibles à N-2 et N-3.
 */
const PENALTY = {
  sameSpeciesAsPrevious: 15,
  returnTooSoon: 20,
  grainLegumeTooSoon: 10,
  strawAfterMaize: 10,
  strawCerealPressure: 5,
  cap: 35,
} as const;

const CODE_TO_SPECIES: Record<string, string> = {
  BTH: "ble_tendre", BTP: "ble_tendre", BDH: "ble_dur", BDP: "ble_dur", ORH: "orge", ORP: "orge",
  AVH: "avoine", AVP: "avoine", SGH: "seigle", SGP: "seigle", SGL: "seigle", TTH: "triticale",
  TTP: "triticale", EPE: "epeautre", MIS: "mais", MIE: "mais", SOG: "sorgho", CZH: "colza", CZP: "colza",
  // PPH (prairie permanente) et PPP (plante à parfum) ne sont pas du pois : PHI et PPR le sont
  TRN: "tournesol", PHI: "pois", PPR: "pois", POI: "pois", FVL: "feverole", FEV: "feverole",
  FVP: "feverole", SOJ: "soja", LUZ: "luzerne", LEC: "lentille", LEN: "lentille", PCH: "pois_chiche",
  HAR: "haricot",
};

/** Ordre important : « blé dur » avant « blé », « pois chiche » avant « pois ». */
const LABEL_TO_SPECIES: [string, string][] = [
  ["blé dur", "ble_dur"], ["blé", "ble_tendre"], ["orge", "orge"], ["avoine", "avoine"],
  ["seigle", "seigle"], ["triticale", "triticale"], ["épeautre", "epeautre"], ["maïs", "mais"],
  ["sorgho", "sorgho"], ["colza", "colza"], ["tournesol", "tournesol"], ["pois chiche", "pois_chiche"],
  ["féverole", "feverole"], ["fèverole", "feverole"], ["pois", "pois"], ["soja", "soja"],
  ["lentille", "lentille"], ["lupin", "lupin_blanc"], ["luzerne", "luzerne"], ["haricot", "haricot"],
];

/** Code ou libellé RPG d'une culture passée vers l'identifiant d'espèce du catalogue (ou null). */
export function speciesIdFromCrop(code?: string | null, label?: string | null): string | null {
  const c = (code ?? "").trim().toUpperCase();
  if (c && CODE_TO_SPECIES[c]) return CODE_TO_SPECIES[c];
  const l = (label ?? "").toLowerCase();
  if (!l) return null;
  return LABEL_TO_SPECIES.find(([k]) => l.includes(k))?.[1] ?? null;
}

/** Vrai si l'historique RPG du profil est la valeur type de secours (service RPG sans réponse). */
export function historiqueDeSecours(profile: ParcelProfile): boolean {
  const m = profile.metadata as { origins?: { history?: string }; fallback_sources?: readonly string[] } | undefined;
  if (m?.origins?.history) return m.origins.history === "valeur_type";
  return m?.fallback_sources?.includes("history") ?? false;
}

/** Historique de la parcelle (le plus récent d'abord) en listes d'espèces par campagne. */
export function speciesHistoryFromProfile(profile: ParcelProfile): string[][] {
  // Historique de secours : il vient d'une autre parcelle, il ne doit rien pénaliser ici
  if (historiqueDeSecours(profile)) return [];
  const out: string[][] = [];
  let anneePrecedente: number | null = null;
  for (const h of profile.history.rotation_history ?? []) {
    // Millésime absent (requête RPG en échec) : campagne inconnue, pour garder l'écart réel en années
    if (anneePrecedente != null && h.year != null) {
      for (let a = anneePrecedente - 1; a > h.year; a--) out.push([]);
    }
    if (h.year != null) anneePrecedente = h.year;
    const id = speciesIdFromCrop(h.code_cultu, h.label);
    out.push(id ? [id] : []);
  }
  if (out.length === 0) {
    const prev = profile.history.previous_crop;
    const id = speciesIdFromCrop(prev.code_cultu, prev.label);
    if (id) out.push([id]);
  }
  return out;
}

export interface RotationPenalty {
  /** Points à retirer au score de l'association (0 à 35). */
  penalty: number;
  warnings: string[];
}

/**
 * Pénalité de retour pour un ensemble d'espèces semé après `history` (campagnes, la plus récente
 * d'abord). Fonction pure, utilisée par le plan pluriannuel et exposée pour le matcher.
 */
export function rotationPenaltyFromHistory(speciesIds: string[], history: string[][]): RotationPenalty {
  let penalty = 0;
  const warnings: string[] = [];
  const prev = history[0] ?? [];
  const name = (id: string) => PLANT_BY_ID.get(id)?.common_name ?? id;
  /** Nombre de campagnes depuis la dernière culture vérifiant `pred` (1 = précédent), ou null. */
  const yearsSince = (pred: (id: string) => boolean): number | null => {
    const i = history.findIndex((year) => year.some(pred));
    return i < 0 ? null : i + 1;
  };

  for (const id of new Set(speciesIds)) {
    const gapRule = MIN_RETURN_GAP_YEARS[id];
    const since = yearsSince((h) => h === id);
    const returnsTooSoon = gapRule != null && since != null && since < gapRule.years;

    if (returnsTooSoon) {
      penalty += PENALTY.returnTooSoon;
      warnings.push(
        `${name(id)} revient ${since} an(s) après la précédente : délai minimal ${gapRule.years} ans (${gapRule.reason}).`,
      );
    } else if (prev.includes(id)) {
      penalty += PENALTY.sameSpeciesAsPrevious;
      warnings.push(
        STRAW_CEREALS.has(id)
          ? `${name(id)} sur ${name(id)} : risque de piétin-échaudage et de perte de rendement (Arvalis).`
          : `${name(id)} identique au précédent : rotation interrompue, pression parasitaire accrue.`,
      );
    }

    // Autre légumineuse à graines trop récente (la même espèce est déjà traitée ci-dessus)
    if (GRAIN_LEGUMES.has(id) && !returnsTooSoon) {
      const other = yearsSince((h) => GRAIN_LEGUMES.has(h) && h !== id);
      if (other != null && other < GRAIN_LEGUME_MIN_GAP_YEARS) {
        penalty += PENALTY.grainLegumeTooSoon;
        warnings.push(
          `${name(id)} : légumineuse à graines ${other} an(s) après une autre ; Terres Inovia conseille 5 à 6 ans (maladies racinaires communes).`,
        );
      }
    }

    if (STRAW_CEREALS.has(id)) {
      if (prev.some((h) => FUSARIUM_PRECEDENTS.has(h))) {
        penalty += PENALTY.strawAfterMaize;
        warnings.push(
          `${name(id)} après maïs ou sorgho : risque de fusariose sur épi et de mycotoxine DON (Arvalis) ; broyer et enfouir les résidus.`,
        );
      }
      const strawYears = history.slice(0, 3).filter((year) => year.some((h) => STRAW_CEREALS.has(h))).length;
      if (strawYears >= 2) {
        penalty += PENALTY.strawCerealPressure;
        warnings.push(
          `${name(id)} : ${strawYears} céréales à paille sur les 3 dernières campagnes, pression piétin-verse et piétin-échaudage (Arvalis).`,
        );
      }
    }
  }
  return { penalty: Math.min(PENALTY.cap, penalty), warnings: [...new Set(warnings)] };
}

/** Pénalité de retour d'une association sur la parcelle, d'après l'historique RPG du profil. */
export function rotationReturnPenalty(speciesIds: string[], profile: ParcelProfile): RotationPenalty {
  return rotationPenaltyFromHistory(speciesIds, speciesHistoryFromProfile(profile));
}

/* ------------------------------------------------------------------------------------------------
 * Plan pluriannuel
 * ---------------------------------------------------------------------------------------------- */

export interface RotationStep {
  yearIndex: number;
  campaignLabel: string;
  association: AssociationRecommendation;
  seasonType: "Hiver" | "Printemps / Été" | "Pérenne / Couvert";
  families: string[];
  diseaseBreakNote: string;
  weedBreakNote: string;
  /** BCAE 7 : au moins deux cultures principales différentes sur la fenêtre de 4 ans finissant ici. */
  bcae7Compliant: boolean;
  /** Alertes de délai de retour (pois, féverole, colza, céréales) pour cette campagne. */
  returnWarnings: string[];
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

/** Famille botanique du précédent cultural, déduite de son code ou libellé RPG (vide si inconnue). */
function familiesFromPreviousCrop(profile: ParcelProfile): Set<string> {
  const prev = profile.history.previous_crop;
  const families = new Set<string>();
  if (prev.botanical_family) families.add(prev.botanical_family);
  const id = speciesIdFromCrop(prev.code_cultu, prev.label);
  const fam = id === "triticale" ? "Poaceae" : id ? PLANT_BY_ID.get(id)?.botanical_family : undefined;
  if (fam) families.add(fam);
  return families;
}

/** État de la rotation au fil des campagnes. */
interface RotationState {
  prevFamilies: Set<string>;
  prevSeason: RotationStep["seasonType"] | null;
  prevAssocId: string | null;
  /** Espèces semées par campagne, la plus récente d'abord (historique RPG puis plan). */
  history: string[][];
  /** Culture principale par campagne, la plus récente d'abord (BCAE 7). */
  mainCrops: (string | null)[];
}

/**
 * Note d'une association candidate : score agronomique, corrigé par la répétition, les délais de
 * retour (même règle que `rotationPenaltyFromHistory`), la coupure de famille, l'alternance de
 * saison et la présence d'une légumineuse.
 */
function scoreRotationCandidate(assoc: AssociationRecommendation, state: RotationState): number {
  const specs = getAssocSpecs(assoc);
  const season = classifySeason(specs);

  let score = assoc.score;

  // Ne jamais répéter la même association deux ans de suite
  if (assoc.id === state.prevAssocId) score -= 50;

  // Délais de retour par espèce (pois, féverole, colza, céréales à paille)
  score -= rotationPenaltyFromHistory(assoc.species.map((s) => s.id), state.history).penalty;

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
  state: RotationState,
): AssociationRecommendation | undefined {
  let best: AssociationRecommendation | null = null;
  let bestScore = -Infinity;
  for (const assoc of candidates) {
    const score = scoreRotationCandidate(assoc, state);
    if (score > bestScore) {
      bestScore = score;
      best = assoc;
    }
  }
  return best ?? candidates[0];
}

/**
 * BCAE 7 à la parcelle : au moins deux cultures principales différentes sur 4 ans (fenêtre
 * finissant sur la campagne évaluée). Si l'historique connu est plus court, on juge sur ce qu'on a.
 * Approximation : la culture principale est la première espèce de l'association ; une déclaration
 * PAC sous un code de mélange peut regrouper deux associations différentes sous un même code.
 */
function bcae7WindowCompliant(mainCrop: string, previousMains: (string | null)[]): boolean {
  const window = [mainCrop, ...previousMains.slice(0, 3)].filter((c): c is string => c != null);
  if (window.length < 2) return true;
  return new Set(window).size >= 2;
}

/** Étape de rotation pour l'association retenue : saison, familles, conformité BCAE 7 et notes. */
function buildRotationStep(
  chosen: AssociationRecommendation,
  yearIndex: number,
  startYear: number,
  state: RotationState,
): RotationStep {
  const { prevFamilies, prevSeason } = state;
  const specs = getAssocSpecs(chosen);
  const families = [...new Set(specs.map((s) => s.botanical_family))];
  const seasonType = classifySeason(specs);
  const domFam = dominantFamily(specs);
  const breaksFamily = !prevFamilies.has(domFam);
  const alternatesSeason = prevSeason != null && seasonType !== prevSeason;
  const mainCrop = chosen.species[0]?.id ?? chosen.id;
  const bcae7Compliant = bcae7WindowCompliant(mainCrop, state.mainCrops);
  const returnWarnings = rotationPenaltyFromHistory(chosen.species.map((s) => s.id), state.history).warnings;

  const diseaseBreakNote = breaksFamily
    ? `Rupture de famille dominante (${domFam}) : limite les maladies telluriques et foliaires.`
    : `Même famille dominante que la campagne précédente (${domFam}) : la compagne (${families.join(", ")}) ne remplace pas une vraie coupure sanitaire.`;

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
    returnWarnings,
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
  // Indicateurs relatifs internes (0 à 100), sans unité agronomique
  const returnIssues = steps.filter((s) => s.returnWarnings.length > 0).length;
  const sanitaryBreakScore = Math.max(
    0,
    Math.min(100, Math.round(55 + (familyBreaks / transitions) * 35 + Math.min(10, allFamilies.size * 2.5)) - returnIssues * 10),
  );
  const weedBreakScore = Math.min(
    100,
    Math.round(50 + (seasonAlternations / transitions) * 40 + (distinctMainAssocs >= 3 ? 10 : 0)),
  );

  const bcae7GlobalCompliant = steps.every((s) => s.bcae7Compliant);
  const mainCrops = new Set(steps.map((s) => s.association.species[0]?.id ?? s.association.id)).size;

  const bcae7Summary = bcae7GlobalCompliant
    ? `Conforme au critère parcellaire de la BCAE 7 (au moins deux cultures principales différentes sur toute fenêtre de 4 ans) : ${mainCrops} cultures principales et ${allFamilies.size} familles botaniques sur ${horizonYears} campagnes. Le critère de 35 % de rotation se vérifie à l'échelle de l'exploitation.`
    : `Vigilance BCAE 7 : une fenêtre de 4 ans ne compte qu'une seule culture principale sur cette parcelle. Changer de culture principale (sources : fiches techniques Telepac BCAE 7).`;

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
 * en maximisant la coupure des maladies/adventices, les délais de retour et la conformité BCAE 7.
 */
export function buildMultiYearRotation(
  profile: ParcelProfile,
  recommendations: RecommendationResult,
  horizonYears: 3 | 4 | 5 = 4,
): RotationPlan {
  const candidates = recommendations.top_associations.slice(0, 12);
  const startYear = new Date().getFullYear();

  const history = speciesHistoryFromProfile(profile);
  const state: RotationState = {
    prevFamilies: familiesFromPreviousCrop(profile),
    prevSeason: null,
    prevAssocId: null,
    history,
    mainCrops: history.map((year) => year[0] ?? null),
  };
  const steps: RotationStep[] = [];

  for (let i = 0; i < horizonYears; i++) {
    const chosen = pickRotationCandidate(candidates, state);
    if (!chosen) break;

    const step = buildRotationStep(chosen, i, startYear, state);
    steps.push(step);

    state.history = [chosen.species.map((s) => s.id), ...state.history];
    state.mainCrops = [chosen.species[0]?.id ?? chosen.id, ...state.mainCrops];
    state.prevAssocId = chosen.id;
    state.prevSeason = step.seasonType;
    state.prevFamilies = new Set(step.families);
  }

  return summarizeRotation(steps, horizonYears);
}
