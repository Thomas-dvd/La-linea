/**
 * Conformité d'un assolement à la PAC 2023-2027 telle qu'appliquée en France métropolitaine
 * (règles en vigueur pour la CAMPAGNE 2026, dernière campagne dont les textes sont publiés au
 * 05/12/2026, date de vérification des sources ci-dessous).
 *
 * Périmètre :
 *  - Conditionnalité BCAE 7 : rotation OU diversification des cultures sur les terres arables ;
 *  - Conditionnalité BCAE 8 : part minimale de terres non productives (supprimée) et maintien des
 *    éléments du paysage (non calculable à partir d'un assolement) ;
 *  - Conditionnalité BCAE 6 : couverture des sols pendant les périodes sensibles (non calculable
 *    de façon fiable : renvoyée « à vérifier » avec les surfaces concernées) ;
 *  - Éco-régime, voie des pratiques agroécologiques, compartiment « terres arables » :
 *    barème de points de diversification des cultures.
 *
 * Sources officielles (consultées en ligne le 05/12/2026) :
 *  [BCAE7]  MASA, « Fiche conditionnalité 2026 – Métropole – BCAE 7 : La rotation et la
 *           diversification des cultures », telepac, campagne 2026 (23 p., annexes 1 à 5).
 *  [BCAE6]  MASA, « Fiche conditionnalité 2026 – Métropole – BCAE 6 : La couverture minimale des
 *           sols pendant les périodes sensibles », telepac, campagne 2026.
 *  [BCAE8]  MASA, « Fiche conditionnalité 2026 – Métropole – BCAE 8 : Maintien des éléments
 *           topographiques du paysage – Interdiction de couper les haies et les arbres pendant la
 *           période de nidification », telepac, campagne 2026.
 *  [R1468]  Règlement (UE) 2024/1468 du 14 mai 2024 modifiant les règlements (UE) 2021/2115 et
 *           2021/2116 (normes BCAE, exemptions de contrôles et de sanctions).
 *  [ECO]    Instruction technique DGPE/SDPAC/2026-438 du 27/07/2026 relative à l'écorégime
 *           (abroge DGPE/SDPAC/2025-498 du 01/08/2025), § II.1 « Diversification des cultures sur
 *           les terres arables » et § VIII.1 « Niveaux de paiement » ; arrêté du 17 mars 2023
 *           modifié ; art. D. 614-111 du code rural et de la pêche maritime (CRPM).
 *  [CULT]   Notice telepac « Dossier PAC – campagne 2026 : Cultures et précisions », partie 1
 *           (colonne « Catégorie écorégime »).
 *  [D2026]  Décret n° 2026-991 du 23 octobre 2026 (JO du 25/10/2026, NOR AGRT2626454D) :
 *           dérogation sécheresse à la BCAE 6 (art. D. 614-50 CRPM) pour la campagne 2026.
 *
 * Conventions d'entrée :
 *  - `previousCropIds[0]` = culture principale de N-1, `[1]` = N-2, `[2]` = N-3.
 *    Les valeurs peuvent être des identifiants TERRA (`crops.ts`) ou les mots-clés
 *    « prairie_temporaire », « prairie » et « jachere ».
 *  - `isGrassland: true` = prairie temporaire (≤ 5 ans) ou surface en herbe déclarée en terre
 *    arable ; la culture `cropId` est alors ignorée pour la classification.
 *  - Les prairies permanentes et cultures permanentes ne font pas partie de l'entrée : leur effet
 *    (points PP de l'éco-régime, exemption BCAE 7 « > 75 % de la SAU en herbe ») n'est évalué que
 *    sur les surfaces fournies et signalé dans les remarques.
 */

import { CROP_BY_ID } from "./crops.js";

// ---------------------------------------------------------------------------
// Types publics
// ---------------------------------------------------------------------------

export type PacStatut = "conforme" | "non conforme" | "à vérifier" | "non applicable";

export interface PacParcelInput {
  id: string;
  name: string;
  areaHa: number;
  cropId: string;
  previousCropIds?: string[];
  isGrassland?: boolean;
}

export interface PacInput {
  parcels: PacParcelInput[];
  /** Surface totale en terres arables de l'exploitation, si elle dépasse la somme des parcelles fournies. */
  totalArableHa?: number;
}

export interface PacRegle {
  id: string;
  libelle: string;
  statut: PacStatut;
  /** Constat chiffré */
  detail: string;
  /** Ce qu'il faut changer (ou vérifier) */
  conseil: string;
  /** Texte réglementaire précis et daté */
  source: string;
}

export type EcoCategorie =
  | "prairies_temporaires_jacheres"
  | "legumineuses"
  | "cereales_hiver"
  | "cereales_printemps"
  | "plantes_sarclees"
  | "oleagineux_hiver"
  | "oleagineux_printemps"
  | "autres_cultures";

export interface EcoCategorieDetail {
  categorie: EcoCategorie;
  libelle: string;
  surfaceHa: number;
  /** Part des terres arables (0–1) */
  part: number;
  points: number;
  /** Barème appliqué à cette catégorie */
  bareme: string;
}

export interface EcoRegimeResult {
  niveau: "aucun" | "standard" | "superieur";
  points: number;
  detail: EcoCategorieDetail[];
  /** Points hors catégories (bloc céréales/oléagineux « ensemble ≥ 10 % », terres arables < 10 ha) */
  bonus: { libelle: string; points: number }[];
  terresArablesHa: number;
  remarques: string[];
  source: string;
}

export interface PacResult {
  campagne: number;
  regles: PacRegle[];
  ecoRegime: EcoRegimeResult;
  avertissements: string[];
}

// ---------------------------------------------------------------------------
// Sources (texte cité dans chaque règle)
// ---------------------------------------------------------------------------

const SRC_BCAE7 =
  "Fiche conditionnalité 2026 – Métropole – BCAE 7 « La rotation et la diversification des cultures » (MASA, telepac, campagne 2026)";
const SRC_BCAE6 =
  "Fiche conditionnalité 2026 – Métropole – BCAE 6 « La couverture minimale des sols pendant les périodes sensibles » (MASA, telepac, campagne 2026), § 3 et § 4 (grille) ; art. D. 614-50 CRPM ; décret n° 2026-991 du 23/10/2026 (dérogation sécheresse 2026)";
const SRC_BCAE8 =
  "Fiche conditionnalité 2026 – Métropole – BCAE 8 « Maintien des éléments topographiques du paysage – Interdiction de couper les haies et les arbres pendant la période de nidification » (MASA, telepac, campagne 2026)";
const SRC_R1468 =
  "Règlement (UE) 2024/1468 du 14 mai 2024 modifiant le règlement (UE) 2021/2115 (annexe III, BCAE 8) ; Fiche conditionnalité 2026 – BCAE 8 (MASA, telepac)";
const SRC_ECO =
  "Instruction technique DGPE/SDPAC/2026-438 du 27/07/2026 relative à l'écorégime, § II.1 et § VIII.1 ; arrêté du 17 mars 2023 modifié ; art. D. 614-111 CRPM ; notice telepac « Cultures et précisions » campagne 2026";

/** Campagne PAC dont les règles sont appliquées. */
export const PAC_CAMPAGNE = 2026;

// ---------------------------------------------------------------------------
// Seuils réglementaires
// ---------------------------------------------------------------------------

/** [BCAE7] § 2 « Qui est concerné ? » — exemptions et allègements. */
const BCAE7_TA_EXEMPTION_HA = 10; // TA ≤ 10 ha : exemption de la norme (fiche BCAE 7 2026, § 2)
const BCAE7_PART_HERBE_LEG_JACHERE = 0.75; // > 75 % des TA en herbe / légumineuses / jachère (§ 2, annexe 2)
const BCAE7_PART_SAU_HERBE = 0.75; // > 75 % de la SAU en PP / herbe / cultures sous eau (§ 2, annexe 2)
const BCAE7_SAU_SANS_CONTROLE_HA = 30; // SAU < 30 ha : exemptée de CONTRÔLES BCAE 7 à partir de 2026 (§ 2)

/** [BCAE7] § 3.A — critère annuel de rotation. */
const BCAE7_TAUX_ROTATION_ANNUELLE = 0.35; // ≥ 35 % des terres arables cultivées
/** [BCAE7] § 3.B — critère pluriannuel : 2 cultures principales différentes sur 4 ans (2023-2026). */
const BCAE7_FENETRE_PLURIANNUELLE = 4;

/** [BCAE7] § 5 — critère alternatif de diversification (choisi à la télédéclaration depuis 2025). */
const BCAE7_DIV_SEUIL_GRANDE_HA = 30; // « entre 10 et 30 ha » / « plus de 30 ha » de TA (grille § 6)
const BCAE7_DIV_PART_MAX_1 = 0.75; // culture principale ≤ 75 % des TA
const BCAE7_DIV_PART_MAX_2 = 0.95; // deux cultures principales ≤ 95 % des TA (> 30 ha)
/** [BCAE7] § 6, grille de sanctions : écarts n'entraînant qu'une « alerte informative ». */
const BCAE7_TOLERANCE_DIV_PETITE_HA = 0.5; // 10–30 ha : écart ≤ 0,5 ha
const BCAE7_TOLERANCE_HA = 2; // > 30 ha et rotation : écart ≤ 2 ha (ou ≤ 3 % pour la rotation)
const BCAE7_TOLERANCE_ROTATION_PART = 0.03;

/** [ECO] § II.1.b — niveaux. */
const ECO_POINTS_BASE = 4; // « L'obtention de 4 points confère […] le niveau de base »
const ECO_POINTS_SUPERIEUR = 5; // « L'obtention de 5 points ou plus […] le niveau supérieur »
const ECO_BLOC_CAP = 4; // bloc céréales / sarclées / oléagineux : cumul plafonné à 4 points
const ECO_TA_PETITE_HA = 10; // « surfaces totales en terres arables < 10 ha : 2 pts »
const ECO_TA_PETITE_POINTS = 2;

const EPS = 1e-9;

// ---------------------------------------------------------------------------
// Correspondances cultures TERRA → catégories réglementaires
// ---------------------------------------------------------------------------

export const ECO_CATEGORIE_LIBELLES: Record<EcoCategorie, string> = {
  prairies_temporaires_jacheres: "Prairies temporaires et jachères (IAE)",
  legumineuses: "Légumineuses à graines et fourragères",
  cereales_hiver: "Céréales d'hiver",
  cereales_printemps: "Céréales de printemps",
  plantes_sarclees: "Plantes sarclées",
  oleagineux_hiver: "Oléagineux d'hiver",
  oleagineux_printemps: "Oléagineux de printemps",
  autres_cultures: "Autres cultures (potentiel de diversification)",
};

/**
 * Catégorie éco-régime de chaque culture TERRA, d'après la colonne « Catégorie écorégime » de la
 * notice telepac « Cultures et précisions » campagne 2026 [CULT] :
 *  BTH, BDH, ORH, TTH → Céréales d'hiver ; ORP, MIS, SOG → Céréales de printemps ;
 *  CZH → Oléagineux d'hiver ; TRN → Oléagineux de printemps ;
 *  SOJ, PPR/PHI, FEV/FVL, PCH, LEC, LUZ → Protéagineux et légumineuses fourragères ;
 *  BTN, PTC → Plantes sarclées ; CHV → Autres cultures ; JAC → Prairies temporaires et jachères ;
 *  MCR (mélange de céréales d'hiver) → Céréales d'hiver ; MCS → Céréales de printemps ;
 *  MPC (légumineuses à graines prépondérantes) → Protéagineux et légumineuses fourragères.
 *
 * Associations TERRA : les rendements relatifs du référentiel (crops.ts) donnent la céréale
 * prépondérante ; elles sont donc classées en mélange de céréales (MCR/MCS), ce qui est prudent.
 * Une association déclarée MPC (légumineuses prépondérantes) rapporterait des points légumineuses.
 */
export const ECO_CATEGORIE_PAR_CULTURE: Record<string, EcoCategorie> = {
  ble_tendre: "cereales_hiver",
  ble_dur: "cereales_hiver",
  orge_hiver: "cereales_hiver",
  orge_printemps: "cereales_printemps",
  triticale: "cereales_hiver",
  mais_grain: "cereales_printemps",
  sorgho: "cereales_printemps",
  tournesol: "oleagineux_printemps",
  colza: "oleagineux_hiver",
  soja: "legumineuses",
  pois: "legumineuses",
  feverole: "legumineuses",
  pois_chiche: "legumineuses",
  lentille: "legumineuses",
  luzerne: "legumineuses",
  betterave: "plantes_sarclees",
  pomme_de_terre: "plantes_sarclees",
  chanvre: "autres_cultures",
  avoine: "cereales_printemps",
  seigle: "cereales_hiver",
  epeautre: "cereales_hiver",
  lin: "oleagineux_printemps",
  sarrasin: "cereales_printemps",
  lupin: "legumineuses",
  prairie_temporaire: "prairies_temporaires_jacheres",
  assoc_ble_pois: "cereales_hiver",
  assoc_ble_dur_pois: "cereales_hiver",
  assoc_orge_pois: "cereales_printemps",
  assoc_triticale_feverole: "cereales_hiver",
  // Jachère (JAC) : ne rapporte des points que si elle est déclarée IAE (cf. remarques).
  jachere_mellifere: "prairies_temporaires_jacheres",
};

const HERBE_BCAE7 = "Herbe prédominante (prairies, jachères, mélanges légumineuses/graminées)";

/**
 * Catégorie BCAE 7 (« cultures considérées comme différentes pour la rotation et la
 * diversification ») d'après les annexes 3 et 4 de la fiche BCAE 7 2026 [BCAE7].
 */
export const BCAE7_CATEGORIE_PAR_CULTURE: Record<string, string> = {
  ble_tendre: "Blé tendre d'hiver",
  ble_dur: "Blé dur d'hiver",
  orge_hiver: "Orge d'hiver",
  orge_printemps: "Orge de printemps",
  triticale: "Triticale d'hiver",
  mais_grain: "Maïs et maïs semence",
  sorgho: "Sorgho",
  tournesol: "Tournesol",
  colza: "Colza d'hiver",
  soja: "Soja",
  pois: "Pois protéagineux de printemps",
  feverole: "Fève et féverole",
  pois_chiche: "Pois chiche",
  lentille: "Lentille",
  luzerne: "Luzerne",
  betterave: "Betteraves",
  pomme_de_terre: "Pomme de terre",
  chanvre: "Chanvre",
  avoine: "Avoine de printemps",
  seigle: "Seigle d'hiver",
  epeautre: "Épeautre",
  lin: "Lin non textile de printemps",
  sarrasin: "Sarrasin",
  lupin: "Lupin doux de printemps",
  assoc_ble_pois: "Autres céréales et mélanges d'hiver",
  assoc_ble_dur_pois: "Autres céréales et mélanges d'hiver",
  assoc_orge_pois: "Autres céréales et mélanges de printemps",
  assoc_triticale_feverole: "Autres céréales et mélanges d'hiver",
  jachere_mellifere: HERBE_BCAE7,
  // Mots-clés acceptés dans l'historique
  prairie_temporaire: HERBE_BCAE7,
  prairie: HERBE_BCAE7,
  jachere: HERBE_BCAE7,
};

/**
 * Cultures exclues des « terres arables cultivées » (critère annuel) et de la vérification
 * pluriannuelle l'année où elles sont en place : annexe 1 et renvoi (1) de l'annexe 3 [BCAE7]
 * (cultures pluriannuelles dont luzerne LUZ et betterave BTN, prairies temporaires, jachères).
 */
const BCAE7_EXCLUES_ROTATION = new Set(["luzerne", "betterave", "jachere_mellifere", "prairie_temporaire", "prairie", "jachere"]);

/** Légumineuses de la liste 1.3 de la notice « Cultures et précisions » (annexe 2 [BCAE7]). */
function estLegumineuseListe13(cropId: string): boolean {
  return ECO_CATEGORIE_PAR_CULTURE[cropId] === "legumineuses";
}

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

const fmt = (x: number, d = 1) => x.toLocaleString("fr-FR", { maximumFractionDigits: d });
const ha = (x: number) => `${fmt(x, 2)} ha`;
const pct = (x: number) => `${fmt(x * 100, 1)} %`;

function labelCulture(cropId: string): string {
  return CROP_BY_ID[cropId]?.label ?? cropId;
}

function estHerbe(p: PacParcelInput): boolean {
  return p.isGrassland === true || BCAE7_CATEGORIE_PAR_CULTURE[p.cropId] === HERBE_BCAE7;
}

function categorieBcae7(cropId: string, isGrassland?: boolean): string {
  if (isGrassland) return HERBE_BCAE7;
  return BCAE7_CATEGORIE_PAR_CULTURE[cropId] ?? `Culture non référencée (${cropId})`;
}

function exclueRotation(cropId: string, isGrassland?: boolean): boolean {
  return isGrassland === true || BCAE7_EXCLUES_ROTATION.has(cropId);
}

function sommeParCle<T>(items: T[], cle: (x: T) => string, poids: (x: T) => number): Map<string, number> {
  const m = new Map<string, number>();
  for (const it of items) m.set(cle(it), (m.get(cle(it)) ?? 0) + poids(it));
  return m;
}

function regle(r: PacRegle): PacRegle {
  return r;
}

// ---------------------------------------------------------------------------
// BCAE 7
// ---------------------------------------------------------------------------

interface ContexteExploitation {
  parcels: PacParcelInput[];
  sommeParcellesHa: number;
  terresArablesHa: number;
  surfaceInconnueHa: number;
}

function exemptionBcae7(ctx: ContexteExploitation): string | null {
  const { parcels, terresArablesHa, sommeParcellesHa } = ctx;
  if (terresArablesHa <= BCAE7_TA_EXEMPTION_HA + EPS) {
    return `terres arables de ${ha(terresArablesHa)} ≤ ${BCAE7_TA_EXEMPTION_HA} ha`;
  }
  // Exemptions « > 75 % » : calculées sur les seules surfaces connues (parcelles fournies).
  const herbeHa = parcels.filter(estHerbe).reduce((s, p) => s + p.areaHa, 0);
  const legHa = parcels.filter((p) => !estHerbe(p) && estLegumineuseListe13(p.cropId)).reduce((s, p) => s + p.areaHa, 0);
  const partHerbeLeg = (herbeHa + legHa) / terresArablesHa;
  if (partHerbeLeg > BCAE7_PART_HERBE_LEG_JACHERE + EPS) {
    return `${pct(partHerbeLeg)} des terres arables en herbe, légumineuses ou jachère (> 75 %)`;
  }
  const partHerbeSau = sommeParcellesHa > 0 ? herbeHa / Math.max(sommeParcellesHa, terresArablesHa) : 0;
  if (partHerbeSau > BCAE7_PART_SAU_HERBE + EPS) {
    return `${pct(partHerbeSau)} de la surface en herbe (> 75 % de la SAU)`;
  }
  return null;
}

interface Evaluation {
  statut: PacStatut;
  detail: string;
  conseil: string;
}

function diversificationBcae7(ctx: ContexteExploitation): Evaluation {
  const { parcels, terresArablesHa, surfaceInconnueHa } = ctx;
  const parts = [...sommeParCle(parcels, (p) => categorieBcae7(p.cropId, p.isGrassland), (p) => p.areaHa).entries()]
    .map(([cat, s]) => ({ cat, s, part: s / terresArablesHa }))
    .sort((a, b) => b.s - a.s);
  const n = parts.length;
  const grande = terresArablesHa > BCAE7_DIV_SEUIL_GRANDE_HA + EPS;
  const minCultures = grande ? 3 : 2;
  const p1 = parts[0]?.part ?? 0;
  const p2 = p1 + (parts[1]?.part ?? 0);
  const ecart1Ha = Math.max(0, (p1 - BCAE7_DIV_PART_MAX_1) * terresArablesHa);
  const ecart2Ha = grande ? Math.max(0, (p2 - BCAE7_DIV_PART_MAX_2) * terresArablesHa) : 0;
  const ok = n >= minCultures && ecart1Ha <= EPS && ecart2Ha <= EPS;

  const repartition = parts.map((x) => `${x.cat} ${pct(x.part)}`).join(", ");
  let detail =
    `${ha(terresArablesHa)} de terres arables (${grande ? "> 30 ha : 3 cultures minimum, principale ≤ 75 %, deux principales ≤ 95 %" : "10 à 30 ha : 2 cultures minimum, principale ≤ 75 %"}). ` +
    `${n} culture(s) au sens de la BCAE 7 : ${repartition}.`;
  if (!ok && n >= minCultures) {
    const ecart = ecart1Ha + ecart2Ha;
    const tol = grande ? BCAE7_TOLERANCE_HA : BCAE7_TOLERANCE_DIV_PETITE_HA;
    if (ecart <= tol + EPS) detail += ` Écart de ${ha(ecart)} ≤ ${ha(tol)} : simple alerte informative selon la grille de sanctions.`;
  }
  if (surfaceInconnueHa > EPS) {
    detail += ` ${ha(surfaceInconnueHa)} de terres arables sans culture renseignée : le résultat dépend de leur assolement.`;
    return {
      statut: "à vérifier",
      detail,
      conseil: "Renseigner la culture de toutes les terres arables de l'exploitation pour conclure sur la diversification.",
    };
  }

  const conseils: string[] = [];
  if (n < minCultures) conseils.push(`implanter au moins ${minCultures - n} culture(s) principale(s) supplémentaire(s) d'une catégorie différente`);
  if (ecart1Ha > EPS) conseils.push(`réduire « ${parts[0].cat} » d'au moins ${ha(ecart1Ha)} (≤ 75 % des terres arables)`);
  if (ecart2Ha > EPS) conseils.push(`réduire les deux cultures principales d'au moins ${ha(ecart2Ha)} au total (≤ 95 % des terres arables)`);
  return {
    statut: ok ? "conforme" : "non conforme",
    detail,
    conseil: ok
      ? "Critère de diversification respecté : il peut être choisi lors de la télédéclaration à la place du critère de rotation."
      : `Pour respecter la diversification : ${conseils.join(" ; ")}.`,
  };
}

function rotationAnnuelleBcae7(ctx: ContexteExploitation): Evaluation {
  const cultivees = ctx.parcels.filter((p) => !exclueRotation(p.cropId, p.isGrassland));
  const cultiveesHa = cultivees.reduce((s, p) => s + p.areaHa, 0);
  if (cultiveesHa <= EPS) {
    return {
      statut: "non applicable",
      detail: "Aucune terre arable « cultivée » au sens de la BCAE 7 (hors prairies temporaires, jachères et cultures pluriannuelles).",
      conseil: "Aucun changement nécessaire.",
    };
  }
  let tourneHa = 0;
  let inconnuHa = 0;
  const nonTournees: string[] = [];
  for (const p of cultivees) {
    const prec = p.previousCropIds?.[0];
    if (prec === undefined || prec === "") {
      inconnuHa += p.areaHa;
      continue;
    }
    if (categorieBcae7(prec) !== categorieBcae7(p.cropId)) tourneHa += p.areaHa;
    else nonTournees.push(`${p.name} (${labelCulture(p.cropId)} après ${labelCulture(prec)}, ${ha(p.areaHa)})`);
  }
  const taux = tourneHa / cultiveesHa;
  const tauxMax = (tourneHa + inconnuHa) / cultiveesHa;
  const requisHa = BCAE7_TAUX_ROTATION_ANNUELLE * cultiveesHa;
  let detail =
    `${ha(tourneHa)} sur ${ha(cultiveesHa)} de terres arables cultivées changent de culture principale par rapport à N-1, soit ${pct(taux)} (seuil 35 %, soit ${ha(requisHa)}). ` +
    "Hypothèse : aucune culture secondaire (non renseignée).";
  if (inconnuHa > EPS) detail += ` Précédent inconnu sur ${ha(inconnuHa)}.`;
  if (nonTournees.length) detail += ` Sans changement : ${nonTournees.join(" ; ")}.`;

  if (taux + EPS >= BCAE7_TAUX_ROTATION_ANNUELLE) {
    return { statut: "conforme", detail, conseil: "Critère annuel de rotation respecté." };
  }
  const manqueHa = requisHa - tourneHa;
  if (tauxMax + EPS >= BCAE7_TAUX_ROTATION_ANNUELLE) {
    return {
      statut: "à vérifier",
      detail,
      conseil: `Renseigner la culture de N-1 des parcelles sans historique : il manque ${ha(manqueHa)} de parcelles ayant changé de culture.`,
    };
  }
  if (manqueHa <= BCAE7_TOLERANCE_HA + EPS || manqueHa / cultiveesHa <= BCAE7_TOLERANCE_ROTATION_PART + EPS) {
    detail += ` Écart de ${ha(manqueHa)} (≤ 2 ha ou ≤ 3 %) : simple alerte informative selon la grille de sanctions.`;
  }
  return {
    statut: "non conforme",
    detail,
    conseil:
      `Changer de culture principale sur au moins ${ha(manqueHa)} supplémentaires, ou implanter une culture secondaire (couvert d'interculture différent des cultures principales encadrantes) sur cette surface ; ` +
      "ou opter pour le critère de diversification à la télédéclaration.",
  };
}

function rotationPluriannuelleBcae7(ctx: ContexteExploitation): Evaluation {
  const cultivees = ctx.parcels.filter((p) => !exclueRotation(p.cropId, p.isGrassland));
  if (cultivees.length === 0) {
    return {
      statut: "non applicable",
      detail: "Aucune parcelle en culture annuelle cette année : le critère pluriannuel ne s'applique pas.",
      conseil: "Aucun changement nécessaire.",
    };
  }
  const debut = PAC_CAMPAGNE - BCAE7_FENETRE_PLURIANNUELLE + 1;
  const enEcart: PacParcelInput[] = [];
  const inconnues: PacParcelInput[] = [];
  for (const p of cultivees) {
    const hist = (p.previousCropIds ?? []).slice(0, BCAE7_FENETRE_PLURIANNUELLE - 1).filter((c) => c !== "");
    // Une prairie temporaire, une jachère ou une culture pluriannuelle dans la fenêtre suffit.
    if (hist.some((c) => exclueRotation(c))) continue;
    const cats = new Set([categorieBcae7(p.cropId), ...hist.map((c) => categorieBcae7(c))]);
    if (cats.size >= 2) continue;
    if (hist.length < BCAE7_FENETRE_PLURIANNUELLE - 1) inconnues.push(p);
    else enEcart.push(p);
  }
  const ecartHa = enEcart.reduce((s, p) => s + p.areaHa, 0);
  const inconnuHa = inconnues.reduce((s, p) => s + p.areaHa, 0);
  let detail = `Fenêtre ${debut}-${PAC_CAMPAGNE} : au moins 2 cultures principales différentes par parcelle (ou une culture secondaire chaque année). ${cultivees.length} parcelle(s) en culture annuelle examinée(s).`;
  if (enEcart.length) {
    detail += ` Monoculture sur 4 ans : ${enEcart.map((p) => `${p.name} (${labelCulture(p.cropId)}, ${ha(p.areaHa)})`).join(" ; ")}.`;
    const totalHa = cultivees.reduce((s, p) => s + p.areaHa, 0);
    if (ecartHa <= BCAE7_TOLERANCE_HA + EPS || ecartHa / totalHa <= BCAE7_TOLERANCE_ROTATION_PART + EPS) {
      detail += ` Écart de ${ha(ecartHa)} (≤ 2 ha ou ≤ 3 %) : simple alerte informative selon la grille de sanctions.`;
    }
  }
  if (inconnues.length) {
    detail += ` Historique incomplet (moins de 3 précédents) et une seule culture connue : ${inconnues.map((p) => `${p.name} (${ha(p.areaHa)})`).join(" ; ")}.`;
  }
  detail += " Hypothèse : aucune culture secondaire (non renseignée).";
  if (enEcart.length) {
    return {
      statut: "non conforme",
      detail,
      conseil:
        `Implanter dès cette campagne une culture principale d'une autre catégorie sur ${enEcart.map((p) => p.name).join(", ")} (${ha(ecartHa)}), ` +
        "ou y prouver une culture secondaire chaque année ; ou opter pour le critère de diversification.",
    };
  }
  if (inconnues.length) {
    return {
      statut: "à vérifier",
      detail,
      conseil: `Renseigner les cultures des 3 campagnes précédentes pour ${inconnues.map((p) => p.name).join(", ")} (${ha(inconnuHa)}).`,
    };
  }
  return { statut: "conforme", detail, conseil: "Critère pluriannuel de rotation respecté." };
}

function reglesBcae7(ctx: ContexteExploitation, ecoPoints: number): PacRegle[] {
  const exemption = exemptionBcae7(ctx);
  const sauConnueHa = Math.max(ctx.sommeParcellesHa, ctx.terresArablesHa);
  const mentionControle =
    sauConnueHa < BCAE7_SAU_SANS_CONTROLE_HA
      ? ` Les parcelles fournies totalisent ${ha(sauConnueHa)} : si la SAU totale est inférieure à 30 ha, l'exploitation n'est plus contrôlée au titre de la BCAE 7 depuis 2026 (l'obligation demeure).`
      : "";
  const mentionsCommunes =
    " Exemptions non évaluables ici : exploitation en agriculture biologique ; communes de la plaine du Rhin (Alsace), où la diversification se mesure au barème à points (3 points minimum" +
    `, ${ecoPoints} point(s) calculé(s) ici sur les terres arables).`;

  if (exemption) {
    const na = (id: string, libelle: string): PacRegle => ({
      id,
      libelle,
      statut: "non applicable",
      detail: `Exploitation exemptée de la BCAE 7 : ${exemption}.`,
      conseil: "Aucun changement nécessaire.",
      source: `${SRC_BCAE7}, § 2 « Qui est concerné ? »`,
    });
    return [
      {
        ...na("bcae7", "BCAE 7 – Rotation ou diversification des cultures (synthèse)"),
        detail: `Exploitation exemptée de la BCAE 7 : ${exemption}.${mentionControle}`,
      },
      na("bcae7-diversification", "BCAE 7 – Critère de diversification"),
      na("bcae7-rotation-annuelle", "BCAE 7 – Rotation : critère annuel (35 %)"),
      na("bcae7-rotation-pluriannuelle", "BCAE 7 – Rotation : critère pluriannuel (4 ans)"),
    ];
  }

  const div = diversificationBcae7(ctx);
  const ann = rotationAnnuelleBcae7(ctx);
  const plu = rotationPluriannuelleBcae7(ctx);
  const okOuNa = (s: PacStatut) => s === "conforme" || s === "non applicable";
  const rotationStatut: PacStatut =
    okOuNa(ann.statut) && okOuNa(plu.statut)
      ? "conforme"
      : ann.statut === "non conforme" || plu.statut === "non conforme"
        ? "non conforme"
        : "à vérifier";

  let synthese: PacStatut;
  let detail: string;
  let conseil: string;
  if (div.statut === "conforme" || rotationStatut === "conforme") {
    synthese = "conforme";
    const voies = [div.statut === "conforme" ? "diversification" : null, rotationStatut === "conforme" ? "rotation" : null].filter(Boolean);
    detail = `Norme respectée par le critère de ${voies.join(" et par celui de ")}.`;
    conseil =
      div.statut === "conforme" && rotationStatut !== "conforme"
        ? "Cocher le critère de diversification lors de la télédéclaration (la rotation n'est pas respectée)."
        : rotationStatut === "conforme" && div.statut !== "conforme"
          ? "Conserver le critère de rotation lors de la télédéclaration (la diversification n'est pas respectée)."
          : "Les deux critères sont respectés ; choisir l'un ou l'autre à la télédéclaration.";
  } else if (div.statut === "à vérifier" || rotationStatut === "à vérifier") {
    synthese = "à vérifier";
    detail = `Diversification : ${div.statut} ; rotation : ${rotationStatut}. Données insuffisantes pour conclure.`;
    conseil = [div.statut === "à vérifier" ? div.conseil : null, rotationStatut === "à vérifier" ? `${ann.statut === "à vérifier" ? ann.conseil : ""} ${plu.statut === "à vérifier" ? plu.conseil : ""}`.trim() : null]
      .filter(Boolean)
      .join(" ");
  } else {
    synthese = "non conforme";
    detail = "Ni le critère de diversification ni le critère de rotation ne sont respectés.";
    conseil = `Le plus simple : ${div.conseil.replace(/^Pour respecter la diversification : /, "")}`;
  }
  detail += mentionControle + mentionsCommunes;

  return [
    regle({ id: "bcae7", libelle: "BCAE 7 – Rotation ou diversification des cultures (synthèse)", statut: synthese, detail, conseil, source: `${SRC_BCAE7}, § 2, 3 et 5` }),
    regle({ id: "bcae7-diversification", libelle: "BCAE 7 – Critère de diversification", ...div, source: `${SRC_BCAE7}, § 5, § 6 (grille) et annexe 3` }),
    regle({ id: "bcae7-rotation-annuelle", libelle: "BCAE 7 – Rotation : critère annuel (35 %)", ...ann, source: `${SRC_BCAE7}, § 3.A et annexes 1 et 3` }),
    regle({ id: "bcae7-rotation-pluriannuelle", libelle: "BCAE 7 – Rotation : critère pluriannuel (4 ans)", ...plu, source: `${SRC_BCAE7}, § 3.B` }),
  ];
}

// ---------------------------------------------------------------------------
// BCAE 8 et BCAE 6
// ---------------------------------------------------------------------------

function reglesBcae8(): PacRegle[] {
  return [
    {
      id: "bcae8-terres-non-productives",
      libelle: "BCAE 8 – Part minimale de terres arables non productives (ancienne exigence de 4 %)",
      statut: "non applicable",
      detail:
        "Exigence supprimée depuis la campagne 2024 par le règlement (UE) 2024/1468 : il n'est plus obligatoire de consacrer une part des terres arables à la jachère ou à des éléments non productifs. La fiche BCAE 8 de 2026 ne contient plus que le maintien des éléments du paysage et l'interdiction de taille en période de nidification.",
      conseil: "Aucune surface non productive imposée. Les jachères et IAE restent valorisables via l'éco-régime.",
      source: SRC_R1468,
    },
    {
      id: "bcae8-elements-paysage",
      libelle: "BCAE 8 – Maintien des haies, bosquets et mares ; pas de taille du 16 mars au 15 août",
      statut: "à vérifier",
      detail:
        "Toujours en vigueur en 2026 mais non vérifiable à partir d'un assolement : maintien des haies (unité linéaire ligneuse ≤ 20 m de large), des bosquets et des mares, suppression ou déplacement uniquement sur déclaration préalable à la DDT(M) dans les cas prévus (régime unique de la haie), et interdiction de tailler haies et arbres du 16 mars au 15 août inclus.",
      conseil: "Ne pas arracher de haie, bosquet ou mare sans déclaration préalable à la DDT(M) ; programmer les tailles entre le 16 août et le 15 mars.",
      source: `${SRC_BCAE8}, parties I et II`,
    },
  ];
}

function regleBcae6(ctx: ContexteExploitation): PacRegle {
  const printemps = ctx.parcels.filter((p) => {
    if (estHerbe(p)) return false;
    const c = CROP_BY_ID[p.cropId];
    return c !== undefined && c.season !== "hiver";
  });
  const printempsHa = printemps.reduce((s, p) => s + p.areaHa, 0);
  const jacheresHa = ctx.parcels.filter((p) => p.cropId === "jachere_mellifere").reduce((s, p) => s + p.areaHa, 0);
  let detail =
    `${ha(printempsHa)} de cultures de printemps ou d'été (interculture longue avant semis)` +
    (printemps.length ? ` : ${printemps.map((p) => `${p.name} (${labelCulture(p.cropId)})`).join(", ")}` : "") +
    ". Hors zone vulnérable, ces parcelles doivent porter une couverture végétale pendant 6 semaines entre le 1er septembre et le 30 novembre précédant le semis ; en zone vulnérable, ce sont les règles du programme d'actions nitrates (PAN/PAR) qui s'appliquent.";
  if (jacheresHa > EPS) detail += ` ${ha(jacheresHa)} de jachère : couvert implanté ou spontané au 31 mai, présent au moins 6 mois couvrant le 31 mai et le 31 août.`;
  detail +=
    " La zone (vulnérable ou non), les couverts réellement implantés et une éventuelle dérogation sécheresse (décret n° 2026-991 du 23/10/2026, zones fixées par arrêté) ne sont pas connus : la conformité ne peut pas être calculée.";
  return {
    id: "bcae6",
    libelle: "BCAE 6 – Couverture minimale des sols pendant les périodes sensibles",
    statut: printemps.length || jacheresHa > EPS ? "à vérifier" : "non applicable",
    detail: printemps.length || jacheresHa > EPS ? detail : "Aucune culture de printemps ni jachère : pas d'interculture longue à couvrir cette campagne (règles PAN/PAR à vérifier en zone vulnérable).",
    conseil: printemps.length
      ? "Semer un couvert d'interculture (CIPAN, ou repousses / couvert spontané hors zone vulnérable) après la récolte précédant chaque culture de printemps, et le maintenir au moins 6 semaines entre le 1er septembre et le 30 novembre ; en zone vulnérable, suivre le PAR."
      : "Aucun changement nécessaire.",
    source: SRC_BCAE6,
  };
}

// ---------------------------------------------------------------------------
// Éco-régime, voie des pratiques — compartiment terres arables
// ---------------------------------------------------------------------------

function paliers(part: number, seuils: [number, number][]): number {
  // seuils triés par part croissante : [part minimale, points]
  let pts = 0;
  for (const [s, p] of seuils) if (part + EPS >= s) pts = p;
  return pts;
}

function ecoRegime(ctx: ContexteExploitation): EcoRegimeResult {
  const { parcels, terresArablesHa, surfaceInconnueHa } = ctx;
  const remarques: string[] = [];
  const surfaces = new Map<EcoCategorie, number>();
  const nonClassees: string[] = [];
  for (const p of parcels) {
    const cat: EcoCategorie | undefined = p.isGrassland ? "prairies_temporaires_jacheres" : ECO_CATEGORIE_PAR_CULTURE[p.cropId];
    if (!cat) {
      nonClassees.push(p.cropId);
      continue;
    }
    surfaces.set(cat, (surfaces.get(cat) ?? 0) + p.areaHa);
  }
  const s = (c: EcoCategorie) => surfaces.get(c) ?? 0;
  const part = (c: EcoCategorie) => (terresArablesHa > 0 ? s(c) / terresArablesHa : 0);

  // Barème [ECO] § II.1.b (instruction DGPE/SDPAC/2026-438 du 27/07/2026).
  const ptsPT = paliers(part("prairies_temporaires_jacheres"), [[0.05, 2], [0.3, 3], [0.5, 4]]); // PT ≥ 5 % : 2 ; ≥ 30 % : 3 ; ≥ 50 % : 4
  const legHa = s("legumineuses");
  const ptsLeg = Math.max(paliers(part("legumineuses"), [[0.05, 2], [0.1, 3]]), legHa > 5 + EPS ? 2 : 0); // ≥ 5 % ou > 5 ha : 2 ; ≥ 10 % : 3
  const blocSeuils: Record<string, number> = {
    cereales_hiver: 0.1, // céréales d'hiver ≥ 10 % : 1 pt
    cereales_printemps: 0.1, // céréales de printemps ≥ 10 % : 1 pt
    plantes_sarclees: 0.1, // plantes sarclées ≥ 10 % : 1 pt
    oleagineux_hiver: 0.07, // oléagineux d'hiver ≥ 7 % : 1 pt
    oleagineux_printemps: 0.05, // oléagineux de printemps ≥ 5 % : 1 pt
  };
  const blocPts: Record<string, number> = {};
  for (const [c, seuil] of Object.entries(blocSeuils)) blocPts[c] = part(c as EcoCategorie) + EPS >= seuil ? 1 : 0;
  const blocBrut = Object.values(blocPts).reduce((a, b) => a + b, 0);
  const blocTotal = Math.min(ECO_BLOC_CAP, blocBrut); // cumul plafonné à 4 points
  const bonus: { libelle: string; points: number }[] = [];
  const blocSurface = Object.keys(blocSeuils).reduce((a, c) => a + s(c as EcoCategorie), 0);
  if (blocBrut === 0 && terresArablesHa > 0 && blocSurface / terresArablesHa + EPS >= 0.1) {
    // « Si aucune des 5 conditions ci-dessus ne sont remplies : ensemble des 5 catégories ≥ 10 % des TA : 1 pt »
    bonus.push({ libelle: "Ensemble céréales, plantes sarclées et oléagineux ≥ 10 % des terres arables", points: 1 });
  }
  if (blocBrut > ECO_BLOC_CAP) remarques.push(`Bloc céréales / plantes sarclées / oléagineux : ${blocBrut} points plafonnés à ${ECO_BLOC_CAP}.`);
  const ptsAutres = paliers(part("autres_cultures"), [[0.05, 1], [0.1, 2], [0.25, 3], [0.5, 4], [0.75, 5]]); // 5/10/25/50/75 % : 1 à 5 pts
  if (terresArablesHa > 0 && terresArablesHa < ECO_TA_PETITE_HA - EPS) {
    bonus.push({ libelle: "Terres arables < 10 ha", points: ECO_TA_PETITE_POINTS }); // « surfaces totales en TA < 10 ha : 2 pts »
  }

  const baremes: Record<EcoCategorie, string> = {
    prairies_temporaires_jacheres: "≥ 5 % des TA : 2 pts ; ≥ 30 % : 3 pts ; ≥ 50 % : 4 pts (jachères seulement si déclarées IAE)",
    legumineuses: "≥ 5 % des TA ou > 5 ha : 2 pts ; ≥ 10 % : 3 pts",
    cereales_hiver: "≥ 10 % des TA : 1 pt (bloc plafonné à 4 pts)",
    cereales_printemps: "≥ 10 % des TA : 1 pt (bloc plafonné à 4 pts)",
    plantes_sarclees: "≥ 10 % des TA : 1 pt (bloc plafonné à 4 pts)",
    oleagineux_hiver: "≥ 7 % des TA : 1 pt (bloc plafonné à 4 pts)",
    oleagineux_printemps: "≥ 5 % des TA : 1 pt (bloc plafonné à 4 pts)",
    autres_cultures: "≥ 5 % : 1 pt ; ≥ 10 % : 2 ; ≥ 25 % : 3 ; ≥ 50 % : 4 ; ≥ 75 % : 5",
  };
  const pointsCategorie: Record<EcoCategorie, number> = {
    prairies_temporaires_jacheres: ptsPT,
    legumineuses: ptsLeg,
    cereales_hiver: blocPts.cereales_hiver,
    cereales_printemps: blocPts.cereales_printemps,
    plantes_sarclees: blocPts.plantes_sarclees,
    oleagineux_hiver: blocPts.oleagineux_hiver,
    oleagineux_printemps: blocPts.oleagineux_printemps,
    autres_cultures: ptsAutres,
  };
  const detail: EcoCategorieDetail[] = (Object.keys(ECO_CATEGORIE_LIBELLES) as EcoCategorie[]).map((c) => ({
    categorie: c,
    libelle: ECO_CATEGORIE_LIBELLES[c],
    surfaceHa: s(c),
    part: part(c),
    points: pointsCategorie[c],
    bareme: baremes[c],
  }));
  const points = ptsPT + ptsLeg + blocTotal + ptsAutres + bonus.reduce((a, b) => a + b.points, 0);
  const niveau = points >= ECO_POINTS_SUPERIEUR ? "superieur" : points >= ECO_POINTS_BASE ? "standard" : "aucun";

  if (parcels.some((p) => p.cropId === "jachere_mellifere" && !p.isGrassland)) {
    remarques.push(
      "Jachères comptées dans « Prairies temporaires et jachères » en supposant qu'elles sont déclarées IAE (présentes, non valorisées et sans phytosanitaires du 1er mars au 31 août, ou du 15 avril au 15 octobre pour une jachère mellifère). Sinon, elles ne rapportent aucun point.",
    );
  }
  if (parcels.some((p) => p.cropId.startsWith("assoc_"))) {
    remarques.push("Associations classées en mélange de céréales (céréale prépondérante). Déclarées MPC (légumineuses à graines prépondérantes), elles compteraient en légumineuses.");
  }
  if (nonClassees.length) remarques.push(`Cultures sans catégorie connue, comptées en terres arables sans points : ${[...new Set(nonClassees)].join(", ")}.`);
  if (surfaceInconnueHa > EPS) remarques.push(`${ha(surfaceInconnueHa)} de terres arables sans culture renseignée : aucun point compté, le total est un minimum.`);
  remarques.push(
    "Seul le compartiment « terres arables » est évalué. Les prairies permanentes peuvent ajouter des points (≥ 10 % de la SAU : 1 ; ≥ 40 % : 2 ; ≥ 75 % : 3) mais imposent aussi un non-labour (≥ 80 % niveau de base, ≥ 90 % supérieur) ; les cultures permanentes ont leurs propres exigences d'enherbement. Le niveau versé est celui atteint dans TOUS les compartiments (sauf compartiment < 5 % de la surface admissible).",
  );
  return {
    niveau,
    points,
    detail,
    bonus,
    terresArablesHa,
    remarques,
    source: `${SRC_ECO}. Seuils : 4 points = niveau de base (« standard »), 5 points ou plus = niveau supérieur.`,
  };
}

// ---------------------------------------------------------------------------
// Point d'entrée
// ---------------------------------------------------------------------------

/**
 * Vérifie la conformité d'un assolement aux règles PAC 2023-2027 appliquées en France
 * (campagne 2026) : BCAE 7, BCAE 8, BCAE 6 et éco-régime (voie des pratiques, terres arables).
 */
export function checkPac(input: {
  parcels: { id: string; name: string; areaHa: number; cropId: string; previousCropIds?: string[]; isGrassland?: boolean }[];
  totalArableHa?: number;
}): PacResult {
  const avertissements: string[] = [];
  const parcels = input.parcels.filter((p) => Number.isFinite(p.areaHa) && p.areaHa > 0);
  if (parcels.length < input.parcels.length) avertissements.push(`${input.parcels.length - parcels.length} parcelle(s) de surface nulle ou invalide ignorée(s).`);
  const sommeParcellesHa = parcels.reduce((s, p) => s + p.areaHa, 0);
  let terresArablesHa = sommeParcellesHa;
  if (input.totalArableHa !== undefined && Number.isFinite(input.totalArableHa)) {
    if (input.totalArableHa > sommeParcellesHa + 0.01) terresArablesHa = input.totalArableHa;
    else if (input.totalArableHa < sommeParcellesHa - 0.01)
      avertissements.push(`totalArableHa (${ha(input.totalArableHa)}) inférieur à la somme des parcelles (${ha(sommeParcellesHa)}) : la somme des parcelles est retenue.`);
  }
  const ctx: ContexteExploitation = { parcels, sommeParcellesHa, terresArablesHa, surfaceInconnueHa: Math.max(0, terresArablesHa - sommeParcellesHa) };
  for (const p of parcels) {
    if (!p.isGrassland && !CROP_BY_ID[p.cropId]) avertissements.push(`Culture « ${p.cropId} » (parcelle ${p.name}) absente du référentiel TERRA.`);
  }

  const eco = ecoRegime(ctx);
  const regles: PacRegle[] =
    terresArablesHa > 0
      ? [...reglesBcae7(ctx, eco.points), ...reglesBcae8(), regleBcae6(ctx)]
      : [
          {
            id: "bcae7",
            libelle: "BCAE 7 – Rotation ou diversification des cultures (synthèse)",
            statut: "non applicable",
            detail: "Aucune terre arable renseignée.",
            conseil: "Renseigner les parcelles et leurs cultures.",
            source: SRC_BCAE7,
          },
          ...reglesBcae8(),
        ];
  return { campagne: PAC_CAMPAGNE, regles, ecoRegime: eco, avertissements };
}
