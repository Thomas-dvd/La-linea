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
    const sWater = water.yield_retention_pct;
    let warning: string | undefined;
    if (water.irrigation_needed_mm > 60 && sWater < 80) {
      const peak = water.peak_month ? ` (pic ${water.peak_month})` : "";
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

/** Rotation multi-annuelle (logique programme2) : précédent, retours rapides et précédents favorables. */
function rotationAssessment(plant: PlantSpec, profile: ParcelProfile): RotationAssessment {
  const prev = profile.history.previous_crop;
  const prevFamily = inferFamilyFromCrop(prev.code_cultu, prev.label, prev.botanical_family);

  if (prevFamily && prevFamily === plant.botanical_family) {
    // Retour sur une famille sensible (colza, légumineuses, tournesol, solanacées) : maladies
    // telluriques à forte persistance (hernie, Aphanomyces, sclérotinia, phoma…) → forte pénalité.
    // Céréale après céréale (blé après maïs, orge après blé) : succession courante, perte de
    // l'ordre de 10 % (piétin-échaudage, fusariose ; Arvalis) → pénalité modérée.
    const sensitive = SENSITIVE_RETURN_FAMILIES.has(plant.botanical_family);
    return {
      factor: sensitive ? 0.55 : 0.85,
      score: sensitive ? 55 : 85,
      warning: `Même famille botanique que le précédent (${prev.label ?? prevFamily})`,
    };
  }

  // Famille sensible déjà cultivée deux ou trois ans avant : retour trop rapide
  const olderSameSensitive = profile.history.rotation_history.slice(1, 3).find((h) => {
    const fam = inferFamilyFromCrop(h.code_cultu, h.label, null);
    return fam === plant.botanical_family && SENSITIVE_RETURN_FAMILIES.has(fam);
  });
  if (olderSameSensitive) {
    return {
      factor: 0.75,
      score: 75,
      warning: `Retour rapide (< 3 ans) après ${olderSameSensitive.label} (${olderSameSensitive.year})`,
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
