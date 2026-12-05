import { CROP_BY_ID, cropFromRpgCode, type Crop } from "../crops.js";
import { waterBalance } from "./evaluate.js";
import { CALENDAR, CATCH_CROPS } from "./faoData.js";
import type { ParcelProfile } from "./profile";

/**
 * Programme 2 : impact environnemental d'un choix de culture par rapport à la situation actuelle.
 *
 * Chaque indicateur est chiffré par hectare et pour la surface de la parcelle, avec une explication
 * courte et ses sources. Convention de signe : une valeur POSITIVE est un GAIN pour l'environnement
 * (eau économisée, azote économisé, émissions évitées, mois de sol couvert en plus, famille en plus).
 *
 * Aucune valeur n'est inventée : les références sont regroupées dans `IMPACT_REFS` ci-dessous, chacune
 * avec sa source exacte. Ce qui n'a pas pu être sourcé solidement est laissé de côté (voir la fin du
 * bloc de références et docs/programme2.md, section « Impact environnemental »).
 */

/* ===========================================================================
 * RÉFÉRENCES
 * =========================================================================== */

export const IMPACT_REFS = {
  /**
   * Doses moyennes d'azote MINÉRAL apportées en 2021, en kg N/ha, moyenne sur l'ensemble des
   * parcelles de chaque espèce (parcelles sans apport comprises), France métropolitaine.
   * Source : SSP – Agreste, « Enquête Pratiques culturales en grandes cultures 2021 – Principaux
   * résultats », Agreste Chiffres et Données n° 13, septembre 2024, p. 9, tableau « Apports moyens sur
   * l'ensemble des parcelles », colonne « Azote minéral ».
   * https://www.agreste.agriculture.gouv.fr/agreste-web/download/publication/publie/Chd2413/cd2024-13_PK-GC2021.pdf
   * Les associations TERRA reprennent la ligne « Mélange de céréales avec protéagineux ».
   */
  agresteMineralN: {
    ble_tendre: 166.2,
    ble_dur: 192.3,
    triticale: 93.7,
    colza: 155.5,
    tournesol: 44.2,
    pois: 1.2,
    mais_grain: 143.0,
    betterave: 94.0,
    pomme_de_terre: 145.0,
    feverole: 0.8,
    soja: 2.7,
    orge_printemps: 118.2,
    orge_hiver: 130.2,
    sorgho: 93.6,
    assoc_ble_pois: 14.1,
    assoc_ble_dur_pois: 14.1,
    assoc_orge_pois: 14.1,
    assoc_triticale_feverole: 14.1,
  } as Record<string, number>,
  agresteSource:
    "SSP – Agreste, Enquête Pratiques culturales en grandes cultures 2021, Chiffres et Données n° 13 (sept. 2024), p. 9",

  /**
   * ESTIMATION : légumineuses absentes de l'enquête Agreste 2021 (lentille, pois chiche, luzerne, lupin).
   * Elles fixent l'azote de l'air et ne reçoivent pas d'engrais azoté en conduite normale ; on leur
   * attribue 0 kg N/ha, cohérent avec les légumineuses mesurées par l'enquête (pois 1,2 ; féverole 0,8 ;
   * soja 2,7 kg N/ha). Le guide Terres Inovia du pois (2025) indique que « le pois […] ne demande donc
   * pas d'apport d'engrais azoté ». Signalé comme estimation dans les résultats.
   * Chanvre, vigne et jachère : aucune référence nationale retenue, l'indicateur azote n'est pas calculé.
   */
  legumeNoNEstimate: ["lentille", "pois_chiche", "luzerne", "lupin"] as string[],

  /**
   * Arrière-effet d'une légumineuse à graines (pois, féverole, soja, lentille, pois chiche) sur la
   * culture suivante : 40 kg N/ha d'engrais minéral en moins.
   *  - Valeur centrale : Terres Inovia (V. Lecomte), lettre « Gazote » n° 4, octobre 2021 (DRAAF Grand Est),
   *    « Effet précédent de la LAG : +6.5 q/ha et -40 kg N min/ha de fertilisation azotée par rapport
   *    à un blé de blé ».
   *    https://draaf.grand-est.agriculture.gouv.fr/IMG/pdf/gazote_4-202110-interet_economique_des_legumineuses_sur_la_culture_suivante.pdf
   *  - Fourchette 20 à 60 kg N/ha et cultures concernées (céréales à paille ou colza) : Terres Inovia,
   *    « Guide de culture Pois protéagineux 2025 », p. 2 : « Les doses optimales d'azote sont à réduire
   *    de 20 à 60 kg/ha d'azote, selon les situations, sur les cultures suivantes (céréales à pailles ou colza) ».
   *    https://www.terresinovia.fr/sites/default/files/2025-05/guide-de-culture-pois-conventionnel-2025.pdf
   * Non appliqué au maïs, au tournesol, aux plantes sarclées ni après luzerne : pas de référence chiffrée retenue.
   */
  legumeCarryOverN: { central: 40, min: 20, max: 60 },
  legumeCarryOverSources: [
    "Terres Inovia, Gazote n° 4 (oct. 2021) : −40 kg N min/ha après légumineuse à graines vs blé de blé",
    "Terres Inovia, Guide de culture Pois 2025 : dose à réduire de 20 à 60 kg N/ha sur céréales à paille ou colza",
  ],

  /**
   * Fabrication de l'ammonitrate 33,5 % : 3 785 kg CO2e par tonne d'azote, soit 3,785 kg CO2e/kg N
   * (dont CO2 fossile 3 370, N2O 412, CH4 2,93 ; incertitude 30 %).
   * Source : ADEME, Base Empreinte® (Base Carbone), élément n° 34924 « Ammonitrate – fabrication,
   * 0,335 », statut « Valide générique », contributeur Arvalis (programme GES'TIM+), source
   * Fertilizers Europe, validité janv. 2025.
   * https://data.ademe.fr/datasets/base-carboner (recherche « ammonitrate »)
   */
  ammonitrateManufactureKgCO2ePerKgN: 3.785,
  ammonitrateSource: "ADEME, Base Empreinte n° 34924 « Ammonitrate 33,5 % – fabrication » : 3 785 kg CO2e/t N (GES'TIM+, Fertilizers Europe)",

  /**
   * Émissions directes de N2O au champ : EF1 = 0,010 kg N2O-N par kg N apporté (valeur agrégée par
   * défaut, plage 0,001–0,018). GIEC, « 2019 Refinement to the 2006 IPCC Guidelines for National
   * Greenhouse Gas Inventories », vol. 4, chap. 11, tableau 11.1 (mis à jour).
   * https://www.ipcc-nggip.iges.or.jp/public/2019rf/pdf/4_Volume4/19R_V4_Ch11_Soils_N2O_CO2.pdf
   * Le même tableau donne des valeurs désagrégées (engrais de synthèse en climat humide 0,016 ;
   * climat sec 0,005) : non utilisées, faute de classement climatique fiable de la parcelle.
   * Conversion N2O-N → N2O : 44/28.
   */
  ef1: 0.01,
  n2oPerN2oN: 44 / 28,
  /**
   * Pouvoir de réchauffement global à 100 ans du N2O : 265 (GIEC, AR5, groupe I, chap. 8,
   * tableau 8.7, 2013), valeur utilisée pour les inventaires nationaux sous la CCNUCC.
   */
  gwpN2O: 265,
  n2oSource: "GIEC 2019 Refinement, vol. 4, chap. 11, tableau 11.1 : EF1 = 0,010 kg N2O-N/kg N ; PRG100 N2O = 265 (GIEC AR5)",

  /**
   * Cultures intermédiaires pièges à nitrate (CIPAN).
   * Source : Justes E. et al., « Réduire les fuites de nitrate au moyen de cultures intermédiaires :
   * conséquences sur les bilans d'eau et d'azote, autres services écosystémiques », synthèse de
   * l'étude, INRA (Délégation à l'expertise scientifique, à la prospective et aux études), juin 2012.
   * https://www.inrae.fr/sites/default/files/pdf/7798d22e917e162d38b96a4ace04ae47.pdf
   *  - CIPAN non légumineuses : réduction de la concentration nitrique de l'eau de drainage
   *    « généralement supérieure à 50 % » ;
   *  - légumineuses : efficacité « deux fois plus faible » (soit environ 25 %, ESTIMATION déduite) ;
   *  - après maïs grain : CIPAN « inefficaces (réduction de la concentration nitrique inférieure à 10 %) » ;
   *  - bilan de GES des cultures intermédiaires : « réduction moyenne d'environ 1 tonne équivalent
   *    CO2/ha l'année de l'implantation du couvert, mais avec une forte variabilité » (ESTIMATION) ;
   *  - les résidus laissés en mulch protègent le sol de l'érosion après destruction.
   * L'azote restitué par le couvert à la culture suivante n'est PAS chiffré : l'étude conclut à un
   * effet très variable (positif, nul, voire négatif en interculture courte), sans valeur de référence.
   */
  catchCrop: { nitrateReductionPctNonLegume: 50, nitrateReductionPctLegume: 25, nitrateReductionPctAfterGrainMaize: 0, ghgKgCO2ePerHa: 1000 },
  catchCropSource: "INRA, Justes et al., « Réduire les fuites de nitrate au moyen de cultures intermédiaires », synthèse, juin 2012",

  /**
   * Convention TERRA (pas une valeur de référence) : la couverture hivernale est comptée d'octobre à
   * mars, période où le sol draine et où il est exposé à l'érosion et à la lixiviation du nitrate.
   * Un mois compte comme couvert s'il est entièrement compris entre le mois de semis et le mois de
   * récolte (calendrier `CALENDAR`). Un couvert d'interculture couvre le sol d'octobre jusqu'au mois
   * précédant le semis d'une culture de printemps (gélif ou non : ses résidus restent en mulch).
   */
  winterMonths: [10, 11, 12, 1, 2, 3],
} as const;

/* ===========================================================================
 * TYPES
 * =========================================================================== */

export interface ImpactIndicator {
  id: "eau" | "azote" | "ges_azote" | "nitrate" | "ges_couvert" | "couverture_hiver" | "diversite";
  label: string;
  /** Valeur par hectare (gain positif) ; null si non calculable */
  perHa: number | null;
  /** Valeur pour la surface de la parcelle ; null si l'indicateur ne s'additionne pas en surface */
  total: number | null;
  /** Unité de `perHa` */
  unit: string;
  /** Unité de `total` (null si pas de total) */
  totalUnit: string | null;
  /** Vrai si la valeur repose en partie sur une estimation signalée */
  estimate: boolean;
  explanation: string;
  sources: string[];
}

export interface NitrogenScenario {
  cropId: string;
  /** Dose minérale de référence Agreste (kg N/ha), null si aucune référence */
  agresteDose: number | null;
  /** Réduction due au précédent légumineuse (kg N/ha) */
  precedentCredit: number;
  /** Dose nette de l'année (kg N/ha) */
  netDose: number | null;
  /** Économie procurée à la culture suivante si cette culture est une légumineuse à graines (kg N/ha) */
  nextCropCredit: number;
}

export interface ImpactComparison {
  current: { cropId: string; label: string; inferred: boolean } | null;
  proposed: { cropId: string; label: string };
  catchCrop: { id: string; label: string } | null;
  areaHa: number;
  irrigable: boolean;
  water: ImpactIndicator;
  nitrogen: ImpactIndicator & { current: NitrogenScenario | null; proposed: NitrogenScenario };
  ghgNitrogen: ImpactIndicator;
  winterCover: ImpactIndicator & { currentMonths: number | null; proposedMonths: number | null };
  diversity: ImpactIndicator & { familiesBefore: string[]; newFamily: boolean };
  /** Présents seulement si un couvert d'interculture est proposé */
  nitrate: ImpactIndicator | null;
  ghgCatchCrop: ImpactIndicator | null;
  /** Tous les indicateurs calculés, dans l'ordre d'affichage */
  indicators: ImpactIndicator[];
  /** Limites de la méthode à garder en tête */
  caveats: string[];
}

export interface FarmImpactEntry {
  name: string;
  profil: ParcelProfile;
  areaHa: number;
  currentCropId: string | null;
  proposedCropId: string;
  irrigable: boolean;
  catchCropId?: string;
  currentIrrigationMm?: number;
  proposedIrrigationMm?: number;
}

export interface FarmImpactSummary {
  parcels: { name: string; areaHa: number; impact: ImpactComparison }[];
  totals: {
    areaHa: number;
    /** Eau d'irrigation économisée (m³), parcelles irrigables */
    irrigationWaterM3: number;
    /** Déficit hydrique évité, moyenne pondérée par la surface (mm), parcelles non irrigables */
    rainfedDeficitAvoidedMm: number | null;
    /** Azote minéral économisé (kg N) */
    nitrogenKg: number;
    /** Émissions évitées liées à l'azote : fabrication + N2O au champ (kg CO2e) */
    co2eNitrogenKg: number;
    /** Émissions évitées par les couverts (kg CO2e, estimation) */
    co2eCatchCropKg: number;
    /** Hectares couverts × mois en plus sur la période octobre–mars */
    winterCoverHaMonths: number;
    /** Parcelles où une nouvelle famille entre dans la rotation */
    parcelsWithNewFamily: number;
  };
  /** Indicateurs dont au moins une valeur est une estimation ou n'a pas pu être calculée */
  notes: string[];
  /** Phrase de synthèse prête à lire */
  sentence: string;
}

/* ===========================================================================
 * OUTILS
 * =========================================================================== */

const round = (x: number, d = 0) => Math.round(x * 10 ** d) / 10 ** d;
const GRAIN_LEGUMES = ["pois", "feverole", "soja", "lentille", "pois_chiche"];
/** « de janvier », « d'avril »… */
const SOW_MONTH_FR = ["de janvier", "de février", "de mars", "d'avril", "de mai", "de juin", "de juillet", "d'août", "de septembre", "d'octobre", "de novembre", "de décembre"];

/** Nombre formaté à la française (espace simple pour les milliers, zéros décimaux inutiles retirés). */
export function formatFr(x: number, d = 0): string {
  const [i, f] = Math.abs(round(x, d)).toFixed(d).split(".");
  const s = i.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const frac = f?.replace(/0+$/, "");
  return (x < 0 && round(x, d) !== 0 ? "−" : "") + s + (frac ? `,${frac}` : "");
}

function lastHistoryCrop(p: ParcelProfile): Crop | undefined {
  const h = p.history.rotation_history.slice().sort((a, b) => b.year - a.year)[0];
  return cropFromRpgCode(h?.code_cultu ?? p.history.previous_crop.code_cultu);
}

/** Mois (1–12) entièrement compris entre le semis et la récolte. */
function coveredMonths(cropId: string): number[] | null {
  const cal = CALENDAR[cropId];
  if (!cal) return null;
  const out: number[] = [];
  for (let m = (cal.sow % 12) + 1; m !== cal.harvest; m = (m % 12) + 1) out.push(m);
  return out;
}

/* ===========================================================================
 * AZOTE
 * =========================================================================== */

function nitrogenScenario(cropId: string, precedent: Crop | undefined): NitrogenScenario & { estimate: boolean } {
  const crop = CROP_BY_ID[cropId];
  const ref = IMPACT_REFS.agresteMineralN[cropId];
  const estimate = ref == null && IMPACT_REFS.legumeNoNEstimate.includes(cropId);
  const dose = ref ?? (estimate ? 0 : null);
  const beneficiary = !!crop && (crop.family === "cereale_hiver" || crop.id === "colza");
  const precedentCredit =
    dose != null && beneficiary && precedent && GRAIN_LEGUMES.includes(precedent.id) ? Math.min(dose, IMPACT_REFS.legumeCarryOverN.central) : 0;
  return {
    cropId,
    agresteDose: dose,
    precedentCredit,
    netDose: dose == null ? null : round(dose - precedentCredit, 1),
    nextCropCredit: GRAIN_LEGUMES.includes(cropId) ? IMPACT_REFS.legumeCarryOverN.central : 0,
    estimate,
  };
}

/** Émissions liées à 1 kg N d'ammonitrate : fabrication + N2O direct au champ (kg CO2e). */
export function ghgPerKgN(): { manufacture: number; fieldN2O: number; total: number } {
  const r = IMPACT_REFS;
  const fieldN2O = r.ef1 * r.n2oPerN2oN * r.gwpN2O;
  return { manufacture: r.ammonitrateManufactureKgCO2ePerKgN, fieldN2O: round(fieldN2O, 3), total: round(r.ammonitrateManufactureKgCO2ePerKgN + fieldN2O, 3) };
}

/* ===========================================================================
 * COMPARAISON
 * =========================================================================== */

/**
 * Impact environnemental de `proposedCropId` par rapport à `currentCropId` sur une parcelle.
 * Si `currentCropId` est null, la situation actuelle est la reconduction de la dernière culture de
 * l'historique (signalé par `current.inferred`).
 */
export function compareImpact(
  profil: ParcelProfile,
  currentCropId: string | null,
  proposedCropId: string,
  opts: {
    irrigable?: boolean; areaHa?: number; catchCropId?: string;
    /** Irrigation réellement prévue (mm), par exemple celle du plan d'assolement : remplace l'estimation FAO-56 */
    currentIrrigationMm?: number; proposedIrrigationMm?: number;
  } = {},
): ImpactComparison {
  const proposed = CROP_BY_ID[proposedCropId];
  if (!proposed) throw new Error(`Culture inconnue : ${proposedCropId}`);
  const precedent = lastHistoryCrop(profil);
  const currentCrop = currentCropId ? CROP_BY_ID[currentCropId] : precedent;
  if (currentCropId && !currentCrop) throw new Error(`Culture inconnue : ${currentCropId}`);
  const irrigable = opts.irrigable ?? false;
  const areaHa = opts.areaHa ?? profil.parcel.surface_ha ?? 1;
  const cc = opts.catchCropId ? CATCH_CROPS.find((c) => c.id === opts.catchCropId) : undefined;
  if (opts.catchCropId && !cc) throw new Error(`Couvert inconnu : ${opts.catchCropId}`);
  const caveats: string[] = [];
  const curName = currentCrop ? currentCrop.label.toLowerCase() : "la situation actuelle";
  const propName = proposed.label.toLowerCase();
  if (!currentCropId && currentCrop) caveats.push(`Situation actuelle non précisée : reconduction de la dernière culture connue (${currentCrop.label}).`);

  /* --- 1. Eau ------------------------------------------------------------- */
  const waterOf = (c: Crop | undefined) => {
    if (!c) return null;
    const wb = waterBalance(profil, c.id);
    if (!wb) return null;
    // Même règle que evaluateCrop : seules les cultures conduites en irrigué (econ.irrigationMm) sont arrosées.
    return { deficitMm: wb.irrigationMm, irrigatedMm: irrigable && c.econ.irrigationMm ? wb.irrigationMm : 0 };
  };
  const withPlan = (w: ReturnType<typeof waterOf>, mm: number | undefined) => (w && mm != null && Number.isFinite(mm) ? { ...w, irrigatedMm: Math.max(0, Math.round(mm)) } : w);
  const wCur = withPlan(waterOf(currentCrop), opts.currentIrrigationMm);
  const wProp = withPlan(waterOf(proposed), opts.proposedIrrigationMm);
  const fao56 = "FAO-56 (Allen et al., 1998), bilan hydrique mensuel du Programme 2 (waterBalance)";
  let water: ImpactIndicator;
  if (!wCur || !wProp) {
    water = {
      id: "eau", label: irrigable ? "Eau d'irrigation" : "Déficit hydrique évité", perHa: null, total: null,
      unit: irrigable ? "m³/ha" : "mm", totalUnit: irrigable ? "m³" : null, estimate: false,
      explanation: "Bilan hydrique non calculable (culture sans coefficient FAO-56 ou climat incomplet).", sources: [fao56],
    };
  } else if (irrigable) {
    const m3 = (wCur.irrigatedMm - wProp.irrigatedMm) * 10;
    water = {
      id: "eau", label: "Eau d'irrigation économisée", perHa: round(m3), total: round(m3 * areaHa), unit: "m³/ha", totalUnit: "m³", estimate: false,
      explanation: `Besoin net d'irrigation en année moyenne : ${wCur.irrigatedMm} mm pour ${curName}, ${wProp.irrigatedMm} mm pour ${propName} (1 mm = 10 m³/ha).`,
      sources: [fao56],
    };
  } else {
    const mm = wCur.deficitMm - wProp.deficitMm;
    water = {
      id: "eau", label: "Déficit hydrique évité", perHa: round(mm), total: null, unit: "mm", totalUnit: null, estimate: false,
      explanation: `Parcelle non irrigable : déficit en eau en année moyenne de ${wCur.deficitMm} mm pour ${curName} et ${wProp.deficitMm} mm pour ${propName}. Moins de déficit, c'est moins de stress hydrique et de perte de rendement.`,
      sources: [fao56],
    };
  }

  /* --- 2. Azote minéral --------------------------------------------------- */
  const nProp = nitrogenScenario(proposed.id, precedent);
  const nCur = currentCrop ? nitrogenScenario(currentCrop.id, precedent) : null;
  const nEstimate = nProp.estimate || !!nCur?.estimate;
  let nPerHa: number | null = null;
  const parts: string[] = [];
  if (nCur && nCur.netDose != null && nProp.netDose != null) {
    const sameYear = nCur.netDose - nProp.netDose;
    const nextYear = nProp.nextCropCredit - nCur.nextCropCredit;
    nPerHa = round(sameYear + nextYear, 1);
    parts.push(`Dose moyenne nationale d'azote minéral : ${formatFr(nCur.agresteDose!, 1)} kg N/ha pour ${curName}, ${formatFr(nProp.agresteDose!, 1)} kg N/ha pour ${propName} (Agreste 2021).`);
    if (nCur.precedentCredit || nProp.precedentCredit) {
      parts.push(`Précédent ${precedent!.label.toLowerCase()} : ${IMPACT_REFS.legumeCarryOverN.central} kg N/ha en moins sur la céréale à paille ou le colza qui suit (fourchette ${IMPACT_REFS.legumeCarryOverN.min}–${IMPACT_REFS.legumeCarryOverN.max}, Terres Inovia).`);
    }
    if (nextYear > 0) parts.push(`Légumineuse : la céréale à paille ou le colza de l'année suivante économise environ ${nProp.nextCropCredit} kg N/ha (arrière-effet, Terres Inovia).`);
    if (nextYear < 0) parts.push(`La légumineuse actuelle procurait ${nCur.nextCropCredit} kg N/ha d'économie à la culture suivante, perdue avec ${propName}.`);
    if (nEstimate) parts.push("Lentille, pois chiche, luzerne et lupin absents de l'enquête Agreste : 0 kg N/ha retenu (estimation, légumineuses non fertilisées).");
  } else {
    parts.push("Pas de dose nationale de référence pour l'une des cultures (chanvre, vigne, jachère ou culture inconnue) : non chiffré.");
  }
  const nitrogen: ImpactComparison["nitrogen"] = {
    id: "azote", label: "Azote minéral économisé", perHa: nPerHa, total: nPerHa == null ? null : round(nPerHa * areaHa), unit: "kg N/ha", totalUnit: "kg N",
    estimate: nEstimate, explanation: parts.join(" "),
    sources: [IMPACT_REFS.agresteSource, ...(nCur?.precedentCredit || nProp.precedentCredit || nProp.nextCropCredit || nCur?.nextCropCredit ? IMPACT_REFS.legumeCarryOverSources : [])],
    current: nCur ? stripEstimate(nCur) : null,
    proposed: stripEstimate(nProp),
  };

  /* --- 3. GES liés à l'azote ---------------------------------------------- */
  const g = ghgPerKgN();
  const ghgPerHa = nPerHa == null ? null : round(nPerHa * g.total);
  const ghgNitrogen: ImpactIndicator = {
    id: "ges_azote", label: "Émissions évitées (azote)", perHa: ghgPerHa, total: ghgPerHa == null ? null : round(nPerHa! * g.total * areaHa), unit: "kg CO2e/ha", totalUnit: "kg CO2e",
    estimate: nEstimate,
    explanation:
      nPerHa == null
        ? "Non chiffré faute de référence azote."
        : `Chaque kg d'azote d'ammonitrate évité épargne ${formatFr(g.manufacture, 2)} kg CO2e à la fabrication et ${formatFr(g.fieldN2O, 2)} kg CO2e de N2O émis au champ (EF1 1 %, PRG 265), soit ${formatFr(g.total, 2)} kg CO2e/kg N.`,
    sources: [IMPACT_REFS.ammonitrateSource, IMPACT_REFS.n2oSource],
  };

  /* --- 4. Couverture du sol en hiver -------------------------------------- */
  const win = IMPACT_REFS.winterMonths as readonly number[];
  const coverOf = (c: Crop | undefined, withCatch: boolean): number | null => {
    if (!c) return null;
    const months = coveredMonths(c.id);
    if (!months) return null;
    const set = new Set(months.filter((m) => win.includes(m)));
    const sow = CALENDAR[c.id].sow;
    if (withCatch && win.includes(sow) && sow <= 3) for (const m of win) { if (m === sow) break; set.add(m); }
    if (withCatch && sow >= 4 && sow <= 7) for (const m of win) set.add(m);
    return set.size;
  };
  const covCur = coverOf(currentCrop, false);
  const covProp = coverOf(proposed, !!cc);
  const covDelta = covCur != null && covProp != null ? covProp - covCur : null;
  const winterCover: ImpactComparison["winterCover"] = {
    id: "couverture_hiver", label: "Sol couvert en hiver", perHa: covDelta, total: covDelta == null ? null : round(covDelta * areaHa, 1), unit: "mois (oct.–mars)", totalUnit: "ha × mois",
    estimate: false, currentMonths: covCur, proposedMonths: covProp,
    explanation:
      covDelta == null
        ? "Calendrier cultural inconnu pour l'une des cultures : non calculé."
        : `D'octobre à mars, le sol est couvert ${covCur} mois sur 6 avec ${curName} et ${covProp} mois avec ${propName}${cc ? `, précédé d'un couvert de ${cc.label.toLowerCase()} jusqu'au semis ${SOW_MONTH_FR[CALENDAR[proposed.id].sow - 1]}` : ""}. Un sol couvert limite l'érosion et le lessivage du nitrate pendant la période de drainage.`,
    sources: ["Calendriers culturaux du Programme 2 (faoData.ts, CALENDAR) ; convention TERRA octobre–mars", ...(cc ? [IMPACT_REFS.catchCropSource] : [])],
  };
  if (cc && CALENDAR[proposed.id] && CALENDAR[proposed.id].sow >= 8) {
    caveats.push(`${proposed.label} est semé à l'automne : le couvert n'occupe qu'une interculture courte, hors de la période octobre–mars.`);
  }

  /* --- 5. Diversité de la rotation ---------------------------------------- */
  const histFamilies = [...new Set(profil.history.rotation_history.map((h) => cropFromRpgCode(h.code_cultu)?.family).filter((f): f is Crop["family"] => !!f))];
  const famCount = (c: Crop | undefined) => new Set([...histFamilies, ...(c ? [c.family] : [])]).size;
  const newFamily = !histFamilies.includes(proposed.family);
  const divDelta = famCount(proposed) - famCount(currentCrop);
  const famFr = (f: string) => FAMILY_FR[f] ?? f;
  const diversity: ImpactComparison["diversity"] = {
    id: "diversite", label: "Diversité de la rotation", perHa: divDelta, total: null, unit: "famille(s) en plus", totalUnit: null, estimate: false,
    familiesBefore: histFamilies, newFamily,
    explanation: histFamilies.length
      ? newFamily
        ? `${proposed.label} apporte une nouvelle famille (${famFr(proposed.family)}) à un historique composé de : ${histFamilies.map(famFr).join(", ")}.${divDelta === 0 && currentCrop ? ` ${currentCrop.label} en apportait déjà une aussi : pas de gain par rapport à la situation actuelle.` : ""} Allonger la rotation coupe les cycles de maladies, ravageurs et adventices.`
        : `${proposed.label} appartient à une famille déjà présente dans l'historique (${famFr(proposed.family)}).`
      : "Historique de la parcelle inconnu.",
    sources: ["Historique RPG de la parcelle (Programme 1) ; familles du référentiel TERRA (crops.ts)"],
  };

  /* --- Couvert : nitrate et carbone --------------------------------------- */
  let nitrate: ImpactIndicator | null = null;
  let ghgCatchCrop: ImpactIndicator | null = null;
  if (cc) {
    const ref = IMPACT_REFS.catchCrop;
    const afterGrainMaize = precedent?.id === "mais_grain";
    const legume = cc.family === "legumineuse";
    const pct = afterGrainMaize ? ref.nitrateReductionPctAfterGrainMaize : legume ? ref.nitrateReductionPctLegume : ref.nitrateReductionPctNonLegume;
    nitrate = {
      id: "nitrate", label: "Nitrate lessivé en moins (eau de drainage)", perHa: pct, total: null, unit: "% de concentration en nitrate", totalUnit: null,
      estimate: legume || afterGrainMaize,
      explanation: afterGrainMaize
        ? `Après un maïs grain récolté en octobre, le couvert pousse trop peu : réduction du nitrate inférieure à 10 % (INRA 2012), comptée comme nulle.`
        : legume
          ? `${cc.label} : une légumineuse piège environ deux fois moins de nitrate qu'une crucifère ou une graminée (INRA 2012), soit de l'ordre de 25 % (estimation), mais elle restitue de l'azote à la culture suivante.`
          : `${cc.label} : un couvert non légumineux réduit la concentration en nitrate de l'eau de drainage de plus de 50 % dans la plupart des situations (INRA 2012). Valeur basse retenue.`,
      sources: [IMPACT_REFS.catchCropSource],
    };
    ghgCatchCrop = {
      id: "ges_couvert", label: "Émissions évitées (couvert)", perHa: afterGrainMaize ? 0 : ref.ghgKgCO2ePerHa, total: afterGrainMaize ? 0 : round(ref.ghgKgCO2ePerHa * areaHa), unit: "kg CO2e/ha", totalUnit: "kg CO2e",
      estimate: true,
      explanation: afterGrainMaize
        ? "Couvert semé trop tard après maïs grain : biomasse faible, bénéfice carbone non compté."
        : "Bilan de gaz à effet de serre d'une culture intermédiaire (carbone stocké dans le sol, moins un léger surplus de N2O) : environ 1 t CO2e/ha l'année de l'implantation, très variable selon la biomasse (INRA 2012). Estimation.",
      sources: [IMPACT_REFS.catchCropSource],
    };
    caveats.push("L'azote restitué par le couvert à la culture suivante n'est pas chiffré : l'effet varie de négatif à positif selon le drainage et la date de destruction (INRA 2012).");
  }

  caveats.push(
    "Doses d'azote : moyennes nationales Agreste 2021, à remplacer par le plan de fumure de l'exploitation.",
    "GES : seules la fabrication de l'engrais et les émissions directes de N2O sont comptées (émissions indirectes, transport et épandage exclus) : estimation prudente.",
  );

  const indicators = [water, nitrogen, ghgNitrogen, winterCover, diversity, nitrate, ghgCatchCrop].filter((x): x is ImpactIndicator => !!x);
  return {
    current: currentCrop ? { cropId: currentCrop.id, label: currentCrop.label, inferred: !currentCropId } : null,
    proposed: { cropId: proposed.id, label: proposed.label },
    catchCrop: cc ? { id: cc.id, label: cc.label } : null,
    areaHa,
    irrigable,
    water,
    nitrogen,
    ghgNitrogen,
    winterCover,
    diversity,
    nitrate,
    ghgCatchCrop,
    indicators,
    caveats,
  };
}

function stripEstimate({ estimate: _e, ...s }: NitrogenScenario & { estimate: boolean }): NitrogenScenario {
  return s;
}

const FAMILY_FR: Record<string, string> = {
  cereale_hiver: "céréales à paille",
  cereale_ete: "céréales d'été",
  oleagineux: "oléagineux",
  legumineuse: "légumineuses",
  fourrage: "fourrages",
  racine: "plantes sarclées",
  association: "cultures associées",
};

/* ===========================================================================
 * SYNTHÈSE EXPLOITATION
 * =========================================================================== */

/** Additionne les impacts de plusieurs parcelles et rédige une phrase de synthèse. */
export function farmImpactSummary(entries: FarmImpactEntry[]): FarmImpactSummary {
  const parcels = entries.map((e) => ({
    name: e.name,
    areaHa: e.areaHa,
    impact: compareImpact(e.profil, e.currentCropId, e.proposedCropId, { irrigable: e.irrigable, areaHa: e.areaHa, catchCropId: e.catchCropId, currentIrrigationMm: e.currentIrrigationMm, proposedIrrigationMm: e.proposedIrrigationMm }),
  }));
  const sum = (f: (i: ImpactComparison) => number | null) => parcels.reduce((s, p) => s + (f(p.impact) ?? 0), 0);
  const rainfed = parcels.filter((p) => !p.impact.irrigable && p.impact.water.perHa != null);
  const rainfedArea = rainfed.reduce((s, p) => s + p.areaHa, 0);
  const totals: FarmImpactSummary["totals"] = {
    areaHa: round(sum((i) => i.areaHa), 1),
    irrigationWaterM3: round(sum((i) => (i.irrigable ? i.water.total : 0))),
    rainfedDeficitAvoidedMm: rainfedArea > 0 ? round(rainfed.reduce((s, p) => s + p.impact.water.perHa! * p.areaHa, 0) / rainfedArea) : null,
    nitrogenKg: round(sum((i) => i.nitrogen.total)),
    co2eNitrogenKg: round(sum((i) => i.ghgNitrogen.total)),
    co2eCatchCropKg: round(sum((i) => i.ghgCatchCrop?.total ?? 0)),
    winterCoverHaMonths: round(sum((i) => i.winterCover.total), 1),
    parcelsWithNewFamily: parcels.filter((p) => p.impact.diversity.newFamily).length,
  };

  const notes: string[] = [];
  const missingN = parcels.filter((p) => p.impact.nitrogen.perHa == null).map((p) => p.name);
  if (missingN.length) notes.push(`Azote non chiffré (pas de référence nationale) : ${missingN.join(", ")}.`);
  if (parcels.some((p) => p.impact.nitrogen.estimate)) notes.push("Une partie des doses d'azote est estimée (légumineuses absentes de l'enquête Agreste).");
  if (totals.co2eCatchCropKg) notes.push("Le bénéfice carbone des couverts est une estimation (INRA 2012, forte variabilité).");

  return { parcels, totals, notes, sentence: farmSentence(parcels.length, totals) };
}

function farmSentence(n: number, t: FarmImpactSummary["totals"]): string {
  const clauses: string[] = [];
  const signed = (x: number, gain: string, loss: string, unit: string) => (x >= 0 ? `${gain} ${formatFr(x)} ${unit}` : `${loss} ${formatFr(-x)} ${unit}`);
  if (t.irrigationWaterM3) clauses.push(signed(t.irrigationWaterM3, "économise", "consomme en plus", "m³ d'eau d'irrigation par an"));
  if (t.nitrogenKg) clauses.push(signed(t.nitrogenKg, "réduit les apports d'engrais azoté de", "augmente les apports d'engrais azoté de", "kg N"));
  const co2 = t.co2eNitrogenKg + t.co2eCatchCropKg;
  if (co2) {
    const tonnes = co2 / 1000;
    const what = t.co2eCatchCropKg ? "fabrication de l'engrais, N2O au champ et couverts" : "fabrication de l'engrais et N2O au champ";
    clauses.push(`${co2 >= 0 ? "évite" : "ajoute"} ${formatFr(Math.abs(tonnes), 1)} t CO2e (${what})`);
  }
  if (t.winterCoverHaMonths > 0 && t.areaHa > 0) clauses.push(`allonge la couverture hivernale du sol de ${formatFr(t.winterCoverHaMonths / t.areaHa, 1)} mois en moyenne par hectare`);
  if (t.parcelsWithNewFamily) clauses.push(`fait entrer une nouvelle famille de cultures sur ${t.parcelsWithNewFamily} parcelle${t.parcelsWithNewFamily > 1 ? "s" : ""}`);
  const intro = `Sur ${n} parcelle${n > 1 ? "s" : ""} (${formatFr(t.areaHa, 1)} ha), le plan proposé`;
  if (!clauses.length) return `${intro} ne change pas significativement l'impact environnemental par rapport à la situation actuelle.`;
  const body = clauses.length === 1 ? clauses[0] : `${clauses.slice(0, -1).join(", ")} et ${clauses[clauses.length - 1]}`;
  const tail = t.rainfedDeficitAvoidedMm ? ` Sur les parcelles en sec, le déficit hydrique ${t.rainfedDeficitAvoidedMm > 0 ? "baisse" : "augmente"} de ${formatFr(Math.abs(t.rainfedDeficitAvoidedMm))} mm en moyenne.` : "";
  return `${intro} ${body}, par rapport à la situation actuelle (références Agreste, ADEME, GIEC, FAO).${tail}`;
}
