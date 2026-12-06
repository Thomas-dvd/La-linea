/**
 * Rotation pluriannuelle (3 à 5 ans) construite à partir des associations recommandées, en alternant
 * les familles botaniques (coupure des maladies et des adventices), en respectant les délais de
 * retour des espèces sensibles et la BCAE 7.
 *
 * Sources (relues en décembre 2026) :
 * - Pois : Terres Inovia, relayé par Terre-net, « respecter les fréquences de retour du pois (5-6 ans
 *   minimum) », Aphanomyces euteiches attaque les racines de nombreuses légumineuses
 *   (https://www.terre-net.fr/terres-inovia/article/142131/pois-d-hiver-en-cas-de-doute-realisez-un-test-aphanomyces).
 * - Légumineuses à graines entre elles : Terres Inovia, fiche pois et féverole (Agriculture drômoise
 *   2025), délai de retour de 5 à 6 ans entre deux légumineuses de rente (Aphanomyces)
 *   (https://www.agriculture-dromoise.fr/media/ad/AD_2025/482025/poisetfeverole.pdf).
 * - Féverole, 6 ans : guides de culture féverole bio Terres Inovia (2019, 2025), y compris féverole
 *   en association ou en couvert. Hypothèse : chiffre repris des guides, non relu ici (le site
 *   terresinovia.fr refuse la lecture automatique).
 * - Colza, au plus une année sur trois : hypothèse. Aucune page de Terres Inovia lue ne le chiffre ;
 *   un résumé de recherche attribue au guide colza 2026 « au minimum tous les 3 ans » (non relu).
 * - Céréales à paille : BSV Nouvelle-Aquitaine, hors-série prophylaxie céréales à paille (octobre
 *   2025) : blé sur blé et rotations courtes favorisent le piétin-verse, la monoculture de blé le
 *   piétin-échaudage, la fusariose se conserve sur les résidus non enfouis, notamment de maïs
 *   (https://draaf.nouvelle-aquitaine.agriculture.gouv.fr/IMG/pdf/bsv_gc_na_aqui_hors-serie_prophylaxie_cereales_a_paille_20251009.pdf).
 *   Grille de risque DON Arvalis citée de seconde main (non relue).
 * - BCAE 7, fiche technique conditionnalité 2026 (Telepac) : critère pluriannuel vérifié à la
 *   parcelle, au moins deux cultures principales de catégories différentes entre 2023 et 2026, OU une
 *   culture secondaire chaque année ; critère annuel de 35 % à l'échelle de l'exploitation (non
 *   évaluable à la parcelle) ; choix possible du critère de diversification depuis 2025
 *   (https://www2.telepac.agriculture.gouv.fr/telepac/pdf/conditionnalite/2026/technique/Conditionnalite-2026_fiche-technique_BCAE7_rotation.pdf).
 */
import plantsData from "./data/plants.json";
import { familyRotationHit } from "./suitability";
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
 * Le facteur de rotation de `suitability.ts` pénalise déjà, espèce par espèce, la même famille que
 * le précédent et les familles sensibles à N-2 et N-3. Dans le classement (`rotationReturnPenalty`),
 * les règles « même espèce », « délai de retour » et « autre légumineuse à graines » ne retirent,
 * pour une campagne déjà comptée par cette règle de famille, que leur excédent sur les points déjà
 * perdus : l'alerte reste affichée, mais la même culture n'est pas pénalisée deux fois.
 */
const PENALTY = {
  sameSpeciesAsPrevious: 15,
  returnTooSoon: 20,
  grainLegumeTooSoon: 10,
  strawAfterMaize: 10,
  strawCerealPressure: 5,
  cap: 35,
} as const;

/**
 * Codes cultures RPG (libellés : src/lib/data/rpgCodes.ts, table EuroCrops fr_2018). Attention :
 * PPH est la prairie permanente et PPP une plante à parfum pérenne, pas du pois ; le pois se déclare
 * en PHI (hiver), PPR (printemps), PPO (petits pois) ou en pois fourrager (libellé « pois »).
 */
const CODE_TO_SPECIES: Record<string, string> = {
  BTH: "ble_tendre", BTP: "ble_tendre", BDH: "ble_dur", BDP: "ble_dur", ORH: "orge", ORP: "orge",
  AVH: "avoine", AVP: "avoine", SGH: "seigle", SGP: "seigle", TTH: "triticale", TTP: "triticale",
  EPE: "epeautre", MIS: "mais", MIE: "mais", MID: "mais", SOG: "sorgho", CZH: "colza", CZP: "colza",
  TRN: "tournesol", PHI: "pois", PPR: "pois", PPO: "pois", FVL: "feverole", FEV: "feverole",
  SOJ: "soja", LUZ: "luzerne", LUD: "luzerne", LEC: "lentille", LEF: "lentille", PCH: "pois_chiche",
  HAR: "haricot",
};

/** Libellés de mélanges ou de prairies : plusieurs espèces possibles, pas d'espèce unique déduite. */
const MIXED_LABEL = /m[ée]lange|prairie/i;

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
  if (!l || MIXED_LABEL.test(l)) return null;
  return LABEL_TO_SPECIES.find(([k]) => l.includes(k))?.[1] ?? null;
}

/** Vrai si l'historique RPG du profil est la valeur type de secours (service RPG sans réponse). */
export function historiqueDeSecours(profile: ParcelProfile): boolean {
  const m = profile.metadata as { origins?: { history?: string }; fallback_sources?: readonly string[] } | undefined;
  if (m?.origins?.history) return m.origins.history === "valeur_type";
  return m?.fallback_sources?.includes("history") ?? false;
}

/**
 * Historique de la parcelle en listes d'espèces par campagne, la plus récente d'abord : l'indice 0
 * est le précédent, l'indice i la campagne N-(i+1). Avec les années RPG, l'historique est trié par
 * année décroissante et un millésime absent laisse une campagne vide (sans cela, une culture de
 * 2022 suivie d'un trou en 2023 passerait pour N-2 au lieu de N-3).
 */
export function speciesHistoryFromProfile(profile: ParcelProfile): string[][] {
  // Historique de secours : il vient d'une autre parcelle, il ne doit rien pénaliser ici
  if (historiqueDeSecours(profile)) return [];
  const rows = profile.history.rotation_history ?? [];
  const toYear = (h: { code_cultu?: string | null; label?: string | null }) => {
    const id = speciesIdFromCrop(h.code_cultu, h.label);
    return id ? [id] : [];
  };
  if (rows.length === 0) {
    const prev = profile.history.previous_crop;
    const id = speciesIdFromCrop(prev.code_cultu, prev.label);
    return id ? [[id]] : [];
  }
  if (!rows.every((h) => Number.isFinite(h.year))) return rows.map(toYear);
  const latest = Math.max(...rows.map((h) => h.year));
  const oldest = Math.min(...rows.map((h) => h.year));
  const out: string[][] = Array.from({ length: latest - oldest + 1 }, () => []);
  for (const h of rows) {
    const year = out[latest - h.year];
    for (const id of toYear(h)) if (!year.includes(id)) year.push(id);
  }
  return out;
}

export interface RotationPenalty {
  /** Points à retirer au score de l'association (0 à 35). */
  penalty: number;
  /**
   * Points des règles d'espèce portant sur une campagne déjà pénalisée par la règle de famille de
   * `suitability.ts` (non inclus dans `penalty`), par espèce.
   */
  overlap: Record<string, number>;
  warnings: string[];
}

/**
 * Pénalité de retour pour un ensemble d'espèces semé après `history` (campagnes, la plus récente
 * d'abord). Fonction pure, utilisée par le plan pluriannuel et exposée pour le matcher.
 *
 * `alreadyPenalized(id)` donne, pour une espèce, le nombre de campagnes (1 = précédent) que la règle
 * de famille de `suitability.ts` a déjà pénalisé dans le score de cette espèce : les règles même
 * espèce, délai de retour et légumineuses à graines ne retirent alors pas de points pour cette
 * campagne (alerte conservée).
 */
export function rotationPenaltyFromHistory(
  speciesIds: string[],
  history: string[][],
  alreadyPenalized: (id: string) => number | null = () => null,
): RotationPenalty {
  let penalty = 0;
  const overlap: Record<string, number> = {};
  const warnings: string[] = [];
  const prev = history[0] ?? [];
  const name = (id: string) => PLANT_BY_ID.get(id)?.common_name ?? id;
  /** Nombre de campagnes depuis la dernière culture vérifiant `pred` (1 = précédent), ou null. */
  const yearsSince = (pred: (id: string) => boolean): number | null => {
    const i = history.findIndex((year) => year.some(pred));
    return i < 0 ? null : i + 1;
  };

  for (const id of new Set(speciesIds)) {
    const covered = alreadyPenalized(id);
    const points = (n: number, since: number | null) => {
      if (since == null || since !== covered) return n;
      overlap[id] = (overlap[id] ?? 0) + n;
      return 0;
    };
    const gapRule = MIN_RETURN_GAP_YEARS[id];
    const since = yearsSince((h) => h === id);
    const returnsTooSoon = gapRule != null && since != null && since < gapRule.years;

    if (returnsTooSoon) {
      penalty += points(PENALTY.returnTooSoon, since);
      warnings.push(
        `${name(id)} revient ${since} an(s) après la précédente : délai minimal ${gapRule.years} ans (${gapRule.reason}).`,
      );
    } else if (prev.includes(id)) {
      penalty += points(PENALTY.sameSpeciesAsPrevious, 1);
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
        penalty += points(PENALTY.grainLegumeTooSoon, other);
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
  return { penalty: Math.min(PENALTY.cap, penalty), overlap, warnings: [...new Set(warnings)] };
}

/**
 * Points que la règle de famille de `suitability.ts` a retirés au score d'association, estimés en
 * rendant à chaque espèce touchée son score avant coefficient de rotation. Reprend la pondération
 * du matcher (0,74 × (0,65 × moyenne + 0,35 × minimum)) ; approximation (arrondis et plafonds).
 */
function familyRulePoints(scores: number[], factors: (number | null)[]): number {
  if (scores.length === 0) return 0;
  const suit = (xs: number[]) => 0.65 * (xs.reduce((a, b) => a + b, 0) / xs.length) + 0.35 * Math.min(...xs);
  const before = scores.map((s, i) => (factors[i] ? Math.min(100, s / factors[i]!) : s));
  return Math.max(0, 0.74 * (suit(before) - suit(scores)));
}

/**
 * Pénalité de retour d'une association sur la parcelle, d'après l'historique RPG du profil.
 *
 * Quand la règle de famille de `suitability.ts` a déjà pénalisé la même campagne pour une espèce
 * (ex. blé sur blé : coefficient 0,85 sur le blé ; pois sur pois : 0,55 sur le pois), les deux
 * règles ne s'additionnent pas : on ne retire que l'excédent des règles d'espèce sur les points déjà
 * perdus par la règle de famille, soit en pratique la plus sévère des deux. Sans `memberScores`
 * (scores individuels alignés sur `speciesIds`), cet excédent ne peut pas être estimé et les règles
 * d'espèce s'appliquent en entier.
 */
export function rotationReturnPenalty(
  speciesIds: string[],
  profile: ParcelProfile,
  memberScores?: number[],
): RotationPenalty {
  const hits = new Map(
    speciesIds.map((id) => {
      const plant = PLANT_BY_ID.get(id);
      return [id, plant ? familyRotationHit(plant, profile) : null] as const;
    }),
  );
  const res = rotationPenaltyFromHistory(
    speciesIds,
    speciesHistoryFromProfile(profile),
    (id) => hits.get(id)?.campaignsAgo ?? null,
  );
  // Excédent espèce par espèce : les points perdus par une espèce ne compensent pas ceux d'une autre
  const excess = Object.entries(res.overlap).reduce((sum, [id, pts]) => {
    const factor = hits.get(id)?.factor ?? null;
    const already = memberScores
      ? familyRulePoints(memberScores, speciesIds.map((other) => (other === id ? factor : null)))
      : 0;
    return sum + Math.max(0, pts - already);
  }, 0);
  return { ...res, penalty: Math.min(PENALTY.cap, res.penalty + excess) };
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
  /** Pénalité de retour déjà retirée par le matcher au score de chaque association (historique RPG). */
  rankedPenalty: (assoc: AssociationRecommendation) => number;
  /** Première campagne du plan : l'historique est encore celui que le matcher a noté. */
  firstYear: boolean;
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

  // Délais de retour par espèce (pois, féverole, colza, céréales à paille). `assoc.score` contient
  // déjà la pénalité calculée sur l'historique RPG : la première année on n'y touche pas (sinon elle
  // compterait deux fois), ensuite on la remplace par celle de l'historique prolongé par le plan.
  if (!state.firstYear) {
    score += state.rankedPenalty(assoc);
    score -= rotationPenaltyFromHistory(assoc.species.map((s) => s.id), state.history).penalty;
  }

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
    rankedPenalty: (assoc) =>
      rotationReturnPenalty(
        assoc.species.map((s) => s.id),
        profile,
        assoc.species.map((s) => s.individual_score),
      ).penalty,
    firstYear: true,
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
    state.firstYear = false;
  }

  return summarizeRotation(steps, horizonYears);
}
