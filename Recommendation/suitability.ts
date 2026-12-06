import type { CropScore, EcoCropRange, ParcelProfile, PlantSpec, WaterBalanceSummary } from "./types";
import { computeWaterBalance } from "./waterBalance";

/**
 * Courbe trapézoïdale FAO EcoCrop :
 * - 100 dans [opt_min, opt_max]
 * - décroissance linéaire dans [abs_min, opt_min] et [opt_max, abs_max]
 * - 0 hors bornes absolues
 */
export function ecocropTrapScore(value: number, range: EcoCropRange): number {
  if (!Number.isFinite(value)) return 70;
  if (value >= range.opt_min && value <= range.opt_max) return 100;
  if (value < range.abs_min || value > range.abs_max) return 0;
  if (value < range.opt_min) {
    const span = range.opt_min - range.abs_min;
    return span > 0 ? Math.round(((value - range.abs_min) / span) * 100) : 0;
  }
  const span = range.abs_max - range.opt_max;
  return span > 0 ? Math.round(((range.abs_max - value) / span) * 100) : 0;
}

function textureCategory(clay: number | null, sand: number | null): "leger" | "equilibre" | "lourd" | null {
  if (clay == null || sand == null) return null;
  if (sand >= 55) return "leger";
  if (clay >= 35) return "lourd";
  return "equilibre";
}

const RPG_CODE_FAMILY: Record<string, string> = {
  BTH: "Poaceae",
  BDH: "Poaceae",
  ORH: "Poaceae",
  ORP: "Poaceae",
  MIS: "Poaceae",
  AVH: "Poaceae",
  AVP: "Poaceae",
  SGL: "Poaceae",
  TRH: "Poaceae",
  SOG: "Poaceae",
  // Codes RPG réels absents ci-dessus (libellés : src/lib/data/rpgCodes.ts)
  BTP: "Poaceae",
  BDP: "Poaceae",
  MIE: "Poaceae",
  MID: "Poaceae",
  SGH: "Poaceae",
  SGP: "Poaceae",
  TTH: "Poaceae",
  TTP: "Poaceae",
  EPE: "Poaceae",
  PHI: "Fabaceae",
  PPR: "Fabaceae",
  PPO: "Fabaceae",
  FVL: "Fabaceae",
  LEC: "Fabaceae",
  LDH: "Fabaceae",
  LDP: "Fabaceae",
  CZH: "Brassicaceae",
  CZP: "Brassicaceae",
  MOUT: "Brassicaceae",
  TRN: "Asteraceae",
  POI: "Fabaceae",
  FEV: "Fabaceae",
  SOJ: "Fabaceae",
  LUZ: "Fabaceae",
  TRE: "Fabaceae",
  LEN: "Fabaceae",
  PCH: "Fabaceae",
  HAR: "Fabaceae",
  PDT: "Solanaceae",
  TOM: "Solanaceae",
  BET: "Amaranthaceae",
  LIN: "Linaceae",
};

const XEROPHYTIC_ASPHYXIA_SENSITIVE = new Set([
  "pois_chiche",
  "lentille",
  "luzerne",
  "sainfoin",
  "lupin_blanc",
  "ail",
  "oignon",
  "lavande",
  "mais",
  "haricot",
  "pomme_de_terre",
  "tomate",
  "pois",
  "colza",
  "tournesol",
  "chanvre",
  "ble_dur",
  "orge",
]);

function inferFamilyFromCrop(code?: string | null, label?: string | null, explicit?: string | null): string | null {
  if (explicit) return explicit;
  const c = (code ?? "").trim().toUpperCase();
  if (c && RPG_CODE_FAMILY[c]) return RPG_CODE_FAMILY[c];
  const lbl = (label ?? "").toLowerCase();
  if (!lbl) return null;
  if (lbl.includes("blé") || lbl.includes("orge") || lbl.includes("maïs") || lbl.includes("seigle") || lbl.includes("avoine")) {
    return "Poaceae";
  }
  if (lbl.includes("colza") || lbl.includes("moutarde") || lbl.includes("chou")) return "Brassicaceae";
  if (lbl.includes("tournesol")) return "Asteraceae";
  if (lbl.includes("pois") || lbl.includes("féverole") || lbl.includes("soja") || lbl.includes("luzerne") || lbl.includes("trèfle")) {
    return "Fabaceae";
  }
  return null;
}

/**
 * Familles dont le retour rapide est pénalisé fortement : accumulation documentée de bioagresseurs
 * telluriques (Fabacées : Aphanomyces euteiches ; Brassicacées : hernie, phoma ; Astéracées et
 * Solanacées : sclérotinia, verticillium, mildiou ; Linacées : fusariose du lin, retour ≥ 6 ans ;
 * Amaranthacées : nématode à kyste de la betterave ; Apiacées : Pythium (cavity spot) ;
 * Amaryllidacées : pourriture blanche ; Cucurbitacées : fusariose). Sources : Terres Inovia,
 * Arvalis, ITB, CTIFL. Les Poacées n'y figurent pas : céréale après céréale reste courante.
 */
export const SENSITIVE_RETURN_FAMILIES = new Set([
  "Fabaceae",
  "Brassicaceae",
  "Solanaceae",
  "Asteraceae",
  "Linaceae",
  "Amaranthaceae",
  "Apiaceae",
  "Amaryllidaceae",
  "Cucurbitaceae",
]);

/**
 * Calcule la température moyenne sur les mois actifs de la culture (semis -> récolte)
 * à partir de `monthly_mean_c` (12 valeurs jan..déc). Repli sur `annual_mean_c`.
 */
export function growingSeasonMeanTemp(
  plant: PlantSpec,
  monthlyMeanC: (number | null)[] | undefined,
  annualMeanC: number | null,
): number | null {
  if (!monthlyMeanC || monthlyMeanC.length < 12 || !plant.sowing_months.length || !plant.harvest_months.length) {
    return annualMeanC;
  }

  let start = plant.sowing_months[0];
  let end = plant.harvest_months[plant.harvest_months.length - 1];
  if (plant.season === "ete") {
    // Cœur de cycle : dernier mois de semis → premier mois de récolte (maïs [4, 5] → [9, 10] :
    // mai à septembre). Prendre avril et octobre faisait tomber la moyenne alsacienne à 16 °C,
    // sous le TOPMN EcoCrop (18 °C), dans la première région maïsicole de France.
    start = Math.max(...plant.sowing_months);
    end = Math.min(...plant.harvest_months);
  } else if (plant.season === "hiver") {
    // Pour les cultures d'hiver (vernalisation hivernale), la croissance active
    // comparée aux bornes EcoCrop TOPMN..TOPMX s'effectue de mars jusqu'à la récolte.
    start = Math.min(...plant.sowing_months) <= 5 ? Math.min(...plant.sowing_months) : 3;
    const summerHarvest = plant.harvest_months.filter((mo) => mo >= 5);
    end = summerHarvest.length ? Math.max(...summerHarvest) : 10;
  }

  const activeMonths: number[] = [];
  let m = start;
  for (let i = 0; i < 12; i++) {
    activeMonths.push(m);
    if (m === end) break;
    m = (m % 12) + 1;
  }

  const temps = activeMonths
    .map((mo) => monthlyMeanC[mo - 1])
    .filter((v): v is number => v != null && Number.isFinite(v));

  if (!temps.length) return annualMeanC;
  return Math.round((temps.reduce((a, b) => a + b, 0) / temps.length) * 10) / 10;
}

/** Facteur limitant EcoCrop (0–100) accompagné de l'alerte éventuelle à afficher. */
interface Factor {
  score: number;
  warning?: string;
}

/** Minimum des facteurs (loi du minimum de Liebig, EcoCrop) ; 80 par défaut faute de donnée. */
function limitingScore(factors: Factor[]): number {
  return factors.length ? Math.min(...factors.map((f) => f.score)) : 80;
}

/**
 * Drainage non accepté : sur sol hydromorphe, les xérophytes et les racines pivotantes ou bulbeuses
 * tolérantes à la sécheresse sont les plus sensibles à l'asphyxie ; les espèces de sols lourds tolèrent
 * mieux l'excès d'eau. Hors hydromorphie, simple pénalité (70).
 */
function drainageFactor(plant: PlantSpec, profile: ParcelProfile): Factor {
  const drainageClass = profile.soil.drainage.class;
  if (drainageClass && plant.ecocrop.accepted_drainage.includes(drainageClass)) return { score: 100 };
  if (!profile.soil.drainage.hydromorphic) return { score: 70 };
  const asphyxiaSensitive =
    XEROPHYTIC_ASPHYXIA_SENSITIVE.has(plant.id) ||
    (plant.drought_tolerance === "elevee" && (plant.root_type === "pivotante" || plant.root_type === "bulbe"));
  if (asphyxiaSensitive) return { score: 20, warning: "Très sensible à l'hydromorphie / asphyxie racinaire" };
  if (plant.ecocrop.preferred_textures.includes("lourd")) {
    return { score: 60, warning: "Tolérance moyenne à l'excès d'eau" };
  }
  return { score: 35, warning: "Sensible à l'hydromorphie" };
}

/** Facteurs sol EcoCrop : pH, texture, drainage et pierrosité (pour les enracinements profonds). */
function soilFactors(plant: PlantSpec, profile: ParcelProfile): Factor[] {
  const factors: Factor[] = [];
  if (profile.soil.ph != null) {
    const sPh = ecocropTrapScore(profile.soil.ph, plant.ecocrop.ph);
    factors.push({ score: sPh, warning: sPh < 45 ? `pH (${profile.soil.ph}) peu adapté` : undefined });
  }

  const tex = textureCategory(profile.soil.texture.clay_pct, profile.soil.texture.sand_pct);
  if (tex) {
    const ok = plant.ecocrop.preferred_textures.includes(tex);
    factors.push({ score: ok ? 100 : 70, warning: ok ? undefined : `Texture (${tex}) non optimale` });
  }

  if (profile.soil.drainage.class) factors.push(drainageFactor(plant, profile));

  // Plus de 25 % d'éléments grossiers gênent un enracinement profond
  const cf = profile.soil.depth_and_stoniness.coarse_fragments_pct;
  if (cf != null && cf > 25 && plant.root_depth === "profonde") {
    factors.push({ score: 75, warning: `Pierrosité élevée (${cf}%) pour un enracinement profond` });
  }
  return factors;
}

/**
 * Rétention de rendement FAO-33 (Ya/Ym) sous laquelle une culture d'été est annoncée « possible
 * seulement avec irrigation » : 50 %, soit plus de la moitié du rendement perdue en année moyenne.
 *
 * RÉGLAGE DU MOTEUR, SANS NORME PUBLIÉE : le seuil est calé sur la pratique réelle, telle que la
 * simulation la restitue sur des parcelles réelles (scripts/verif-cas-reels.ts, 12 régions) :
 * - Hauts-de-France, Agreste, Recensement agricole 2020 (Études n° 10, juin 2023,
 *   https://draaf.hauts-de-france.agriculture.gouv.fr/IMG/pdf/etude-ra2020-irrigation-21062023-fin.pdf) :
 *   betterave sucrière irriguée sur 3,5 % de sa surface, pommes de terre sur un peu plus d'un tiers
 *   (donc près des deux tiers en sec). La simulation y donne 63 à 67 % de rétention à la betterave,
 *   55 à 59 % à la pomme de terre et 61 à 65 % au maïs : ces cultures ne doivent pas être réservées
 *   à l'irrigation.
 * - France : 29,4 % du maïs grain irrigué en 2023 (Réussir, « Maïs grain : l'évolution de la
 *   production française expliquée en cinq points »), le maïs concentrant un tiers des surfaces
 *   irriguées nationales (même étude Agreste). La simulation donne 41 à 42 % au maïs du Gers et de
 *   la vallée du Rhône, zones où le maïs est conduit irrigué.
 * L'ancien seuil (75 %, avec plafond du score à 45) réservait à l'irrigation le maïs et la betterave
 * du Nord, conduits en sec. Au-dessus du seuil, la perte pèse seulement sur le score, en proportion.
 * Le bilan FAO-56 du moteur ne compte ni remontées capillaires ni enracinement au-delà de 1 m :
 * il surestime le stress des limons profonds, d'où des rétentions basses même dans le Nord.
 *
 * Ne s'applique pas aux espèces très tolérantes à la sécheresse du catalogue (`drought_tolerance`
 * « elevee » : tournesol, sorgho, millet...). Le tournesol est conduit en sec dans la grande majorité
 * des cas : seuls 9 % des tournesols ont été irrigués en France en 2025, et il peut atteindre son
 * potentiel en ne couvrant que 70 % de ses besoins en eau (Terres Inovia, cité par Réussir,
 * « Tournesol : une irrigation à floraison peut faire la différence »). Pour le sorgho et le millet,
 * l'exemption repose sur le trait du catalogue (pas de source lue ici).
 */
export const DRY_YIELD_RETENTION_FLOOR = 50;

/**
 * Facteurs hydriques avec bilan mensuel FAO-56/33 : la pluie annuelle ne sert que de garde-fou hors des
 * limites absolues EcoCrop (pas de double comptage) ; sans irrigation, la rétention de rendement FAO-33
 * devient un facteur limitant.
 */
function waterBalanceFactors(
  plant: PlantSpec,
  profile: ParcelProfile,
  water: WaterBalanceSummary,
  irrigated: boolean,
): Factor[] {
  const factors: Factor[] = [];
  const ann = profile.climate.precipitation.annual_mm;
  if (ann != null) {
    const outLow = !irrigated && ann <= plant.ecocrop.rain_mm.abs_min;
    const outHigh = ann >= plant.ecocrop.rain_mm.abs_max;
    if (outLow || outHigh) {
      factors.push({ score: 20, warning: `Pluviométrie (${ann} mm) hors limites absolues FAO` });
    }
  }

  if (!irrigated) {
    // Score proportionnel à la rétention de rendement (pas de marche d'escalier) : 40 % de perte
    // simulée retirent 40 points au facteur eau, quelle que soit la saison de la culture.
    const sWater = water.yield_retention_pct;
    let warning: string | undefined;
    const peak = water.peak_month ? ` (pic ${water.peak_month})` : "";
    if (plant.season === "ete" && plant.drought_tolerance !== "elevee" && sWater < DRY_YIELD_RETENTION_FLOOR) {
      // Plus de la moitié du rendement perdue en année moyenne (FAO-33) : la culture n'est pas
      // une option en sec. Le score suit déjà la perte (moins de 50) : seul le message s'ajoute.
      warning = `Possible seulement avec irrigation : ${water.irrigation_needed_mm} mm de besoin en eau non couvert${peak}, perte de rendement estimée à ${100 - water.yield_retention_pct} % en sec (FAO-33)`;
    } else if (water.irrigation_needed_mm > 60 && sWater < 80) {
      warning = `Déficit hydrique FAO-56 : ${water.irrigation_needed_mm} mm${peak}`;
    }
    factors.push({ score: sWater, warning });
  }
  return factors;
}

/**
 * Déficit estival sans irrigation (repli sans séries mensuelles) : au-delà de 150 mm pour les espèces
 * peu tolérantes (score de 75 à 12 entre 150 et 320 mm, plafonné à 24 après plus de 25 jours secs
 * consécutifs) et au-delà de 180 mm pour les tolérances modérées (85 à 40 entre 180 et 350 mm).
 */
function summerDeficitFactor(plant: PlantSpec, profile: ParcelProfile): Factor | null {
  const def = profile.climate.evapotranspiration.summer_deficit_mm;
  if (def == null) return null;
  const maxDry = profile.climate.evapotranspiration.max_consecutive_dry_days ?? 0;
  const isSummerExposed =
    plant.season === "ete" || (plant.season === "vivace" && plant.drought_tolerance === "faible");
  if (def <= 150 || !isSummerExposed) return null;

  if (plant.drought_tolerance === "faible") {
    const t = Math.min(1, Math.max(0, (def - 150) / (320 - 150)));
    let sDrought = Math.round(75 - t * (75 - 12));
    if (maxDry > 25) sDrought = Math.min(sDrought, 24);
    const warning = sDrought < 55 ? "Sensible au déficit hydrique estival (sans irrigation)" : undefined;
    return { score: sDrought, warning };
  }
  if (plant.drought_tolerance === "moderee" && def > 180) {
    const t = Math.min(1, Math.max(0, (def - 180) / (350 - 180)));
    const sDrought = Math.round(85 - t * (85 - 40));
    return { score: sDrought, warning: sDrought < 55 ? "Déficit hydrique estival contraignant" : undefined };
  }
  return null;
}

/** Repli sans séries mensuelles : pluie annuelle EcoCrop (au moins 85 si irrigué) puis déficit estival. */
function annualRainFactors(plant: PlantSpec, profile: ParcelProfile, irrigated: boolean): Factor[] {
  const factors: Factor[] = [];
  const ann = profile.climate.precipitation.annual_mm;
  if (ann != null) {
    let sRain = ecocropTrapScore(ann, plant.ecocrop.rain_mm);
    if (irrigated && ann < plant.ecocrop.rain_mm.opt_min) sRain = Math.max(sRain, 85);
    factors.push({ score: sRain, warning: sRain < 45 ? `Pluviométrie (${ann} mm) limite` : undefined });
  }
  if (!irrigated) {
    const drought = summerDeficitFactor(plant, profile);
    if (drought) factors.push(drought);
  }
  return factors;
}

/**
 * Gel : gel d'hiver pour les cultures d'hiver sensibles (plus de 35 jours de gel), saison trop courte ou
 * fraîche pour les espèces gélives, sinon gelée tardive au semis de printemps (FAO EcoCrop).
 */
function frostFactor(plant: PlantSpec, profile: ParcelProfile, seasonTemp: number | null): Factor | null {
  if (plant.frost_tolerance !== "sensible") return null;
  const fd = profile.climate.frost.frost_days_per_year ?? 0;
  const tAnn = profile.climate.temperatures.annual_mean_c ?? 12;
  const ffd = profile.climate.frost.frost_free_days ?? 200;
  const lastFrost = profile.climate.frost.last_spring_frost_mm_dd;

  if (plant.season === "hiver" && fd > 35) return { score: 20, warning: "Risque de gel hivernal" };

  // Les jours de gel annuels (fd) sont des gels d'hiver : ils ne disent rien d'une culture d'été
  // semée après les gelées (mai). Pour elle, seuls le climat froid (tAnn) et la saison comptent.
  const coldClimate = (plant.season !== "ete" && fd > 45) || tAnn < 9;
  const seasonTooCool = seasonTemp != null && seasonTemp < plant.ecocrop.temp_c.opt_min;
  if (coldClimate && (ffd < 160 || seasonTooCool)) {
    const sCold = seasonTemp != null && seasonTemp < plant.ecocrop.temp_c.opt_min - 2 ? 25 : 45;
    return { score: sCold, warning: "Saison trop courte ou fraîche pour cette espèce gélive" };
  }

  if (lastFrost && plant.sowing_months.length) {
    const frostMonth = Number(lastFrost.slice(0, 2));
    const sowMin = Math.min(...plant.sowing_months);
    if (sowMin >= 3 && sowMin <= 6 && frostMonth > sowMin) {
      return { score: 65, warning: `Risque de gelée tardive au semis (${lastFrost})` };
    }
  }
  return null;
}

/**
 * Besoin thermique des grandes cultures d'été, du semis à la maturité, pour les variétés les plus
 * précoces du marché (`need_min`) et pour une variété précoce de référence (`need_ref`).
 * Les valeurs sont des sommes de températures moyennes journalières au-dessus de `base_c`.
 *
 * - Maïs grain : base 6 °C, groupe « très précoce » 1 620 à 1 700 °C·j du semis à la maturité
 *   (équivalences Arvalis, diffusées par la Chambre d'agriculture du Lot-et-Garonne,
 *   « liste DJ variétés maïs FAO »). Semis quand le sol atteint 10 °C (Arvalis).
 * - Sorgho grain : base 6 °C, 1 805 à 1 865 °C·j du semis à la récolte à 25 % d'humidité pour les
 *   variétés très précoces (fiches RGT Dodgge et ARIA, profils Arvalis). Arvalis donne 1 650 à
 *   1 700 °C·j jusqu'au stade ensilage, d'où `need_min` = 1 650 (fourchette prudente) et `need_ref` = 1 800.
 *   Semis du 1er au 10 mai en plaine, sol à 12 °C (Arvalis).
 * - Tournesol : Terres Inovia compte en base 4,8 °C ; 1 780 °C·j pour une variété précoce, 1 840
 *   pour une mi-précoce (fiche Terres Inovia reprise par Agri-Mutuel). Le groupe très précoce n'est
 *   pas chiffré dans ces documents : `need_min` = 1 700 est une HYPOTHÈSE (un peu sous le groupe
 *   précoce), à confirmer sur myvar.fr. Semis sur sol à 8 °C (Terres Inovia). La base 4,8 °C est
 *   gardée car les besoins publiés sont exprimés dans cette base : les convertir en base 6 °C sans
 *   tableau source serait une invention.
 * - Soja : zéro de végétation 6 °C (Terres Inovia, cité par Réussir, « Soja : pourquoi on peut
 *   désormais le cultiver presque partout en France »). Les variétés 000 ont un besoin de 1 300 à
 *   1 400 °C·j et lèvent sur sol à 10-12 °C (même article). Le guide de culture soja 2025 de Terres
 *   Inovia réserve le Nord et le Nord-Est aux groupes 000 et 00, avec semis du 25 avril au 5 mai en
 *   Picardie et Normandie : `need_min` = 1 300, `need_ref` = 1 400 (groupe 000, la référence du Nord).
 *   L'article ne précise pas le stade final : maturité physiologique supposée (HYPOTHÈSE).
 *
 * Autres espèces d'été (maraîchage, millet, sarrasin) : pas de référence fiable, pas de contrôle.
 *
 * `late_harvest` (tournesol seulement) : fenêtre de maturité au-delà de laquelle la récolte devient
 * tardive et risquée, voir `lateHarvestFactor`.
 */
interface ThermalNeed {
  base_c: number;
  need_min: number;
  need_ref: number;
  sowing_temp_c: number;
  late_harvest?: { safe_doy: number; risky_doy: number; limit_doy: number };
}

export const SUMMER_THERMAL_NEEDS: Record<string, ThermalNeed> = {
  mais: { base_c: 6, need_min: 1620, need_ref: 1700, sowing_temp_c: 10 },
  sorgho: { base_c: 6, need_min: 1650, need_ref: 1800, sowing_temp_c: 12 },
  // 243 = 31 août, 273 = 30 septembre, 288 = 15 octobre (voir `lateHarvestFactor`)
  tournesol: {
    base_c: 4.8,
    need_min: 1700,
    need_ref: 1780,
    sowing_temp_c: 8,
    late_harvest: { safe_doy: 243, risky_doy: 273, limit_doy: 288 },
  },
  soja: { base_c: 6, need_min: 1300, need_ref: 1400, sowing_temp_c: 10 },
};

const MONTH_START_DOY = [1, 32, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335, 366];
const MONTH_FR_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

function doyFromMmDd(mmdd: string | null | undefined): number | null {
  if (!mmdd || !/^\d{2}-\d{2}$/.test(mmdd)) return null;
  const m = Number(mmdd.slice(0, 2));
  const d = Number(mmdd.slice(3, 5));
  if (m < 1 || m > 12) return null;
  return MONTH_START_DOY[m - 1] + d - 1;
}

function formatDoy(doy: number): string {
  let m = 0;
  while (m < 11 && doy >= MONTH_START_DOY[m + 1]) m++;
  return `${doy - MONTH_START_DOY[m] + 1} ${MONTH_FR_SHORT[m]}`;
}

/** Température moyenne du jour, interpolée linéairement entre les milieux de mois (jour 1 à 365). */
function dailyMeanC(monthly: number[], doy: number): number {
  const mids = monthly.map((_, i) => (MONTH_START_DOY[i] + MONTH_START_DOY[i + 1] - 1) / 2);
  for (let i = 0; i < 12; i++) {
    const a = mids[i];
    const b = i < 11 ? mids[i + 1] : mids[0] + 365;
    const d = doy < mids[0] ? doy + 365 : doy;
    if (d >= a && d <= b) return monthly[i] + ((d - a) / (b - a)) * (monthly[(i + 1) % 12] - monthly[i]);
  }
  return monthly[0];
}

/** Bilan thermique d'une culture d'été : fenêtre semis-maturité, somme disponible, date de maturité. */
export interface ThermalBalance {
  sowing_doy: number;
  deadline_doy: number;
  available_gdd: number;
  maturity_doy_min: number | null;
  need: ThermalNeed;
}

/**
 * Somme de températures disponible entre le semis possible et la date limite de maturité.
 * Semis : pas avant le premier mois de semis du catalogue, ni avant la dernière gelée de printemps,
 * ni avant que la température moyenne de l'air atteigne le seuil de semis (approximation de la
 * température du sol). Fin : dernier jour du dernier mois de récolte du catalogue, ramenée à la
 * première gelée d'automne si elle survient avant (une espèce gélive s'arrête au premier gel).
 * L'interpolation de moyennes mensuelles sous-estime un peu les degrés-jours en marge de saison.
 */
export function summerThermalBalance(plant: PlantSpec, profile: ParcelProfile): ThermalBalance | null {
  const need = SUMMER_THERMAL_NEEDS[plant.id];
  const monthly = profile.climate.temperatures.monthly_mean_c;
  if (!need || !monthly || monthly.length !== 12 || monthly.some((v) => v == null || !Number.isFinite(v))) return null;
  if (!plant.sowing_months.length || !plant.harvest_months.length) return null;
  const temps = monthly as number[];

  let sowing = MONTH_START_DOY[Math.min(...plant.sowing_months) - 1];
  const lastFrost = doyFromMmDd(profile.climate.frost.last_spring_frost_mm_dd);
  if (lastFrost != null && lastFrost + 1 > sowing && lastFrost < 200) sowing = lastFrost + 1;
  while (sowing < 220 && dailyMeanC(temps, sowing) < need.sowing_temp_c) sowing++;

  let deadline = MONTH_START_DOY[Math.max(...plant.harvest_months)] - 1;
  const firstFrost = doyFromMmDd(profile.climate.frost.first_autumn_frost_mm_dd);
  if (firstFrost != null && firstFrost > 200 && firstFrost < deadline) deadline = firstFrost;

  let sum = 0;
  let maturity: number | null = null;
  for (let d = sowing; d <= deadline; d++) {
    sum += Math.max(0, dailyMeanC(temps, d) - need.base_c);
    if (maturity == null && sum >= need.need_min) maturity = d;
  }
  return { sowing_doy: sowing, deadline_doy: deadline, available_gdd: Math.round(sum), maturity_doy_min: maturity, need };
}

/**
 * Facteur « somme de températures » pour les grandes cultures d'été (loi du minimum EcoCrop) :
 * - disponible ≥ besoin d'une variété précoce de référence : pas de limitation ;
 * - entre le besoin très précoce et la référence : 55, « possible seulement avec une variété très
 *   précoce » (le climat moyen ne couvre pas les années fraîches : maturité non garantie) ;
 * - sous le besoin très précoce : maturité non atteinte en année moyenne, de 40 (90 % du besoin)
 *   à 10 (80 % ou moins).
 * Les paliers 55 / 40 / 10 sont un choix de l'équipe (pas de source chiffrée) : ils placent la
 * culture sous les espèces adaptées sans l'exclure quand une variété très précoce existe.
 */
function thermalTimeFactor(plant: PlantSpec, profile: ParcelProfile): Factor | null {
  const tb = summerThermalBalance(plant, profile);
  if (!tb) return null;
  const { available_gdd: avail, need } = tb;
  const window = `semis vers le ${formatDoy(tb.sowing_doy)}, maturité au plus tard le ${formatDoy(tb.deadline_doy)}`;
  if (avail >= need.need_ref) return { score: 100 };
  if (avail >= need.need_min) {
    return {
      score: 55,
      warning: `Possible seulement avec une variété très précoce : ${avail} °C·j disponibles (${window}), ${need.need_min} à ${need.need_ref} requis`,
    };
  }
  const ratio = avail / need.need_min;
  const score = Math.round(Math.max(10, Math.min(40, 10 + ((ratio - 0.8) / 0.1) * 15)));
  return {
    score,
    warning: `Somme de températures insuffisante pour mûrir : ${avail} °C·j disponibles (${window}), ${need.need_min} requis même en variété très précoce`,
  };
}

/**
 * Écart de température d'une « année fraîche » appliqué à toute la saison. RÉGLAGE de l'équipe, sans
 * source chiffrée : il sert à tester si la culture mûrit encore quand l'été est un peu plus frais que
 * la normale (les normales climatiques du profil sont des moyennes, 2016-2025 avec NASA POWER).
 */
export const COOL_YEAR_SHIFT_C = 1;

/**
 * Jour où une variété précoce de référence (`need_ref`) atteint la maturité une année fraîche
 * (normales − `COOL_YEAR_SHIFT_C`), même semis que `summerThermalBalance`, recherche jusqu'au
 * 31 octobre. Null si la culture n'a pas de fenêtre de récolte tardive ou si le besoin n'est pas atteint.
 */
export function coolYearMaturityDoy(plant: PlantSpec, profile: ParcelProfile): number | null {
  const tb = summerThermalBalance(plant, profile);
  if (!tb || !tb.need.late_harvest) return null;
  const temps = profile.climate.temperatures.monthly_mean_c as number[];
  let sum = 0;
  for (let d = tb.sowing_doy; d <= 304; d++) {
    sum += Math.max(0, dailyMeanC(temps, d) - COOL_YEAR_SHIFT_C - tb.need.base_c);
    if (sum >= tb.need.need_ref) return d;
  }
  return null;
}

/**
 * Récolte tardive du tournesol, jugée sur la date de maturité d'une variété précoce une année fraîche.
 * Faits lus :
 * - Guide de culture tournesol 2021 de Terres Inovia (copie diffusée par un distributeur,
 *   https://pavillard.ch/wp-content/uploads/2021/02/Guide-tournesol-2021.pdf). Rubrique « Sclérotinia » :
 *   viser « une récolte début septembre », les attaques sur capitule les plus nuisibles « sont souvent
 *   observées sur les récoltes tardives ». Rubrique « Botrytis » : « récolter tôt est le moyen le plus
 *   efficace ». Rubrique « Tournesol en double culture » : récolter avant la mi-octobre, après quoi les
 *   derniers points d'humidité sont très longs, voire impossibles à perdre.
 * - La France Agricole, 12/09/2023 (Terres Inovia cité) : récoltes du Nord et de l'Est jusqu'à la
 *   mi-octobre, risque de non-récolte important pour les parcelles tardives du nord
 *   (https://www.lafranceagricole.fr/tournesol/article/844762/comment-gerer-la-recolte-tardive-du-tournesol-dans-le-nord-et-l-est).
 * - Le Betteravier français, 23/02/2026 (Terres Inovia cité) : dans le Nord, variétés très précoces
 *   seulement, offre très limitée ; 4 260 ha de tournesol en Hauts-de-France en 2025 (Agreste et
 *   Terres Inovia), après 11 000 ha en 2023
 *   (https://www.lebetteravier.fr/2026/02/23/precocite-et-profil-maladies-guident-le-choix-varietal/).
 *
 * RÉGLAGE (pas de source chiffrée) : maturité au plus tard le 31 août → 100 ; le 30 septembre → 55
 * (même niveau que « variété très précoce seulement »), décroissance linéaire entre les deux ; après le
 * 30 septembre → 55 ; après le 15 octobre ou jamais atteinte → 40. Le délai entre maturité et récolte
 * (dessiccation du grain) n'est pas chiffré ici.
 */
function lateHarvestFactor(plant: PlantSpec, profile: ParcelProfile): Factor | null {
  const lh = SUMMER_THERMAL_NEEDS[plant.id]?.late_harvest;
  const tb = summerThermalBalance(plant, profile);
  // Maturité non atteinte en année moyenne : déjà pénalisé (et signalé) par `thermalTimeFactor`
  if (!lh || !tb || tb.available_gdd < tb.need.need_min) return null;
  const doy = coolYearMaturityDoy(plant, profile);
  if (doy != null && doy <= lh.safe_doy) return { score: 100 };
  const when = doy == null ? "pas avant novembre" : `vers le ${formatDoy(doy)}`;
  const facts = "sclérotinia et botrytis du capitule plus nuisibles, séchage du grain difficile";
  if (doy == null || doy > lh.limit_doy) {
    return {
      score: 40,
      warning: `Récolte très tardive les années fraîches (maturité ${when}) : risque de non-récolte, ${facts}`,
    };
  }
  const score =
    doy >= lh.risky_doy ? 55 : Math.round(100 - ((doy - lh.safe_doy) / (lh.risky_doy - lh.safe_doy)) * 45);
  return {
    score,
    warning: `Récolte tardive les années fraîches (maturité ${when}, au lieu de fin août) : ${facts}`,
  };
}

/** Échaudage : plus de 18 jours au-dessus de 32 °C pour une céréale d'hiver peu tolérante à la sécheresse. */
function heatFactor(plant: PlantSpec, profile: ParcelProfile): Factor | null {
  const heatDays = profile.climate.temperatures.heat_days_per_year ?? 0;
  const exposed =
    plant.season === "hiver" && plant.botanical_family === "Poaceae" && plant.drought_tolerance !== "elevee";
  if (heatDays > 18 && exposed) return { score: 78, warning: `Risque d'échaudage (${heatDays} j > 32 °C)` };
  return null;
}

/** Facteurs climat : température de saison EcoCrop, eau (bilan FAO ou repli annuel), gel et échaudage. */
function climateFactors(
  plant: PlantSpec,
  profile: ParcelProfile,
  seasonTemp: number | null,
  water: WaterBalanceSummary | null,
  irrigated: boolean,
): Factor[] {
  const factors: Factor[] = [];
  if (seasonTemp != null) {
    const sTemp = ecocropTrapScore(seasonTemp, plant.ecocrop.temp_c);
    const warning = sTemp < 45 ? `Température de saison (${seasonTemp} °C) limite` : undefined;
    factors.push({ score: sTemp, warning });
  }
  factors.push(
    ...(water == null
      ? annualRainFactors(plant, profile, irrigated)
      : waterBalanceFactors(plant, profile, water, irrigated)),
  );
  const frost = frostFactor(plant, profile, seasonTemp);
  if (frost) factors.push(frost);
  const thermal = thermalTimeFactor(plant, profile);
  if (thermal) factors.push(thermal);
  const late = lateHarvestFactor(plant, profile);
  if (late) factors.push(late);
  const heat = heatFactor(plant, profile);
  if (heat) factors.push(heat);
  return factors;
}

/** Pente supérieure à 8 % : facteur 0,78 sauf pour les couverts (érosion, mécanisation). */
function reliefFactorFor(plant: PlantSpec, profile: ParcelProfile): { factor: number; warning?: string } {
  const slope = profile.relief_and_environment.slope_pct;
  if (slope == null || slope <= 8) return { factor: 1 };
  const isCover = plant.push_pull_role === "couvre_sol" || plant.category === "couvert";
  if (isCover) return { factor: 1 };
  return { factor: 0.78, warning: `Pente forte (${slope}%) : privilégier un couvert` };
}

/** Facteur multiplicatif de rotation, score affiché et alerte éventuelle. */
interface RotationAssessment {
  factor: number;
  score: number;
  warning?: string;
}

/**
 * Événement de rotation déjà pénalisé ici par famille botanique : même famille que le précédent
 * (`kind: "previous"`), ou famille sensible cultivée deux ou trois campagnes avant (`"older"`).
 * `campaignsAgo` vaut 1 pour le précédent, 2 ou 3 sinon ; `factor` est le coefficient appliqué au
 * score de l'espèce. `rotation.ts` s'en sert pour ne pas retirer une seconde fois des points pour
 * la même culture (même espèce comptée deux fois).
 */
export interface FamilyRotationHit {
  kind: "previous" | "older";
  campaignsAgo: number;
  factor: number;
  label: string | null;
  year: number | null;
}

/**
 * Groupes de Poacées pour la règle « même famille que le précédent ». Le BSV Nouvelle-Aquitaine,
 * hors-série prophylaxie céréales à paille (9 octobre 2025, d'après Arvalis,
 * https://draaf.nouvelle-aquitaine.agriculture.gouv.fr/IMG/pdf/bsv_gc_na_aqui_hors-serie_prophylaxie_cereales_a_paille_20251009.pdf)
 * conseille d'« alterner les cultures de printemps et d'automne » : piétin-verse favorisé par les
 * céréales fréquentes, piétin-échaudage par la monoculture de blé ; le maïs y figure parmi les bons
 * précédents des céréales (coupure des graminées adventices d'automne), la fusariose se conservant
 * sur ses résidus non enfouis.
 * - « paille » : céréales à paille d'hiver ou de printemps, qui partagent piétins et septoriose ;
 * - « ete » : maïs, sorgho, millet (cultures d'été, semées au printemps) ;
 * - « prairie » : graminées fourragères (ray-grass, dactyle), non pénalisées comme une céréale.
 * Paille après maïs : la fusariose (risque DON) est comptée par `rotationReturnPenalty`
 * (`strawAfterMaize`, rotation.ts) ; elle n'est pas comptée une seconde fois ici.
 */
type PoaceaeGroup = "paille" | "ete" | "prairie";

const STRAW_CEREAL_IDS = new Set(["ble_tendre", "ble_dur", "orge", "avoine", "seigle", "epeautre", "triticale"]);
const SUMMER_CEREAL_IDS = new Set(["mais", "sorgho", "millet"]);
const STRAW_CEREAL_CODES = new Set([
  "BTH", "BTP", "BDH", "BDP", "ORH", "ORP", "AVH", "AVP", "SGH", "SGP", "TTH", "TTP", "EPE", "TRH", "MCR",
]);
const SUMMER_CEREAL_CODES = new Set(["MIS", "MIE", "MID", "SOG", "MLT"]);

function plantPoaceaeGroup(plant: PlantSpec): PoaceaeGroup | null {
  if (plant.botanical_family !== "Poaceae") return null;
  if (STRAW_CEREAL_IDS.has(plant.id)) return "paille";
  if (SUMMER_CEREAL_IDS.has(plant.id)) return "ete";
  if (plant.category === "couvert") return "prairie";
  return null;
}

/** Groupe du précédent (code RPG, sinon libellé) ; null si inconnu. */
function previousPoaceaeGroup(code?: string | null, label?: string | null): PoaceaeGroup | null {
  const c = (code ?? "").trim().toUpperCase();
  if (STRAW_CEREAL_CODES.has(c)) return "paille";
  if (SUMMER_CEREAL_CODES.has(c)) return "ete";
  const lbl = (label ?? "").toLowerCase();
  if (/maïs|mais\b|sorgho|millet/.test(lbl)) return "ete";
  if (/blé|orge|avoine|seigle|triticale|épeautre/.test(lbl)) return "paille";
  if (/prairie|ray-grass|dactyle/.test(lbl)) return "prairie";
  return null;
}

/**
 * Vrai si la succession entre deux Poacées n'est pas une « céréale après céréale » au sens des
 * piétins : paille et culture d'été alternent, et une prairie n'est pas une céréale.
 */
function isHealthyPoaceaeSuccession(plant: PlantSpec, prevCode?: string | null, prevLabel?: string | null): boolean {
  const g = plantPoaceaeGroup(plant);
  const pg = previousPoaceaeGroup(prevCode, prevLabel);
  if (g === "prairie" || pg === "prairie") return true;
  return g != null && pg != null && g !== pg;
}

export function familyRotationHit(plant: PlantSpec, profile: ParcelProfile): FamilyRotationHit | null {
  const prev = profile.history.previous_crop;
  const prevFamily = inferFamilyFromCrop(prev.code_cultu, prev.label, prev.botanical_family);
  if (
    prevFamily &&
    prevFamily === plant.botanical_family &&
    !(prevFamily === "Poaceae" && isHealthyPoaceaeSuccession(plant, prev.code_cultu, prev.label))
  ) {
    // Retour sur une famille sensible (colza, légumineuses, tournesol, solanacées) : maladies
    // telluriques à forte persistance (hernie, Aphanomyces, sclérotinia, phoma…) → forte pénalité.
    // Paille après paille (orge après blé) ou maïs après maïs : succession courante, perte de
    // l'ordre de 10 % (piétins, septoriose ; Arvalis) → pénalité modérée (0,85, réglage du moteur).
    const factor = SENSITIVE_RETURN_FAMILIES.has(plant.botanical_family) ? 0.55 : 0.85;
    return { kind: "previous", campaignsAgo: 1, factor, label: prev.label ?? prevFamily, year: prev.year ?? null };
  }

  // Campagnes N-2 et N-3. Avec les années RPG, on compte en années (un millésime absent ne doit
  // pas rapprocher les plus anciens) ; sans années, par position (le plus récent d'abord).
  const rows = profile.history.rotation_history ?? [];
  const latest = rows.length > 0 && rows.every((h) => Number.isFinite(h.year))
    ? Math.max(...rows.map((h) => h.year))
    : null;
  const candidates = rows
    .map((h, i) => ({ h, ago: latest != null ? latest - h.year + 1 : i + 1 }))
    .filter(({ ago }) => ago === 2 || ago === 3)
    .sort((a, b) => a.ago - b.ago);
  const older = candidates.find(({ h }) => {
    const fam = inferFamilyFromCrop(h.code_cultu, h.label, null);
    return fam === plant.botanical_family && SENSITIVE_RETURN_FAMILIES.has(fam);
  });
  if (older) {
    // Famille sensible déjà cultivée deux ou trois ans avant : retour trop rapide
    return { kind: "older", campaignsAgo: older.ago, factor: 0.75, label: older.h.label ?? null, year: older.h.year ?? null };
  }
  return null;
}

/** Rotation multi-annuelle (logique programme2) : précédent, retours rapides et précédents favorables. */
function rotationAssessment(plant: PlantSpec, profile: ParcelProfile): RotationAssessment {
  const prev = profile.history.previous_crop;
  const prevFamily = inferFamilyFromCrop(prev.code_cultu, prev.label, prev.botanical_family);
  const hit = familyRotationHit(plant, profile);
  if (hit) {
    return {
      factor: hit.factor,
      score: Math.round(hit.factor * 100),
      warning: hit.kind === "previous"
        ? `Même famille botanique que le précédent (${hit.label})`
        : `Retour rapide (< 3 ans) après ${hit.label} (${hit.year})`,
    };
  }

  // Précédents favorables : légumineuse après céréale, céréale après légumineuse (reliquat azoté)
  const favorable =
    (prevFamily === "Poaceae" && plant.nitrogen_fixer) ||
    (prevFamily === "Fabaceae" && plant.botanical_family === "Poaceae");
  if (prevFamily && favorable) return { factor: 1.05, score: 100 };
  return { factor: 1, score: 95 };
}

/** Évalue l'aptitude pédoclimatique d'une plante sur un profil de parcelle (0–100).
 * Logique FAO EcoCrop (facteur limitant, sans compensation entre sol et climat)
 * combinée au bilan hydrique FAO-56/33, au gel (hiver & semis), à la pente et à la rotation.
 */
export function scorePlant(
  plant: PlantSpec,
  profile: ParcelProfile,
  opts: { irrigated?: boolean } = {},
): CropScore {
  const irrigated = Boolean(opts.irrigated);

  const soil = soilFactors(plant, profile);
  const seasonTemp = growingSeasonMeanTemp(
    plant,
    profile.climate.temperatures.monthly_mean_c,
    profile.climate.temperatures.annual_mean_c,
  );
  const water = computeWaterBalance(profile, plant);
  const climate = climateFactors(plant, profile, seasonTemp, water, irrigated);
  const relief = reliefFactorFor(plant, profile);
  const rotation = rotationAssessment(plant, profile);

  const soilScore = limitingScore(soil);
  const climateScore = limitingScore(climate);
  const ecoScore = Math.min(soilScore, climateScore);
  const globalScore = Math.round(Math.max(0, Math.min(100, ecoScore * relief.factor * rotation.factor)));

  // Alertes dans l'ordre d'évaluation : sol, climat, relief, rotation
  const warnings = [...soil, ...climate, relief, rotation]
    .map((f) => f.warning)
    .filter((w): w is string => w !== undefined);

  return {
    id: plant.id,
    common_name: plant.common_name,
    scientific_name: plant.scientific_name,
    botanical_family: plant.botanical_family,
    category: plant.category,
    score: globalScore,
    subscores: {
      soil: soilScore,
      climate: climateScore,
      relief: Math.round(relief.factor * 100),
      rotation: rotation.score,
    },
    water_balance: water,
    warnings,
  };
}
