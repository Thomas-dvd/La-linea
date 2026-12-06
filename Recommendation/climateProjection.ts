/**
 * Projection climatique d'une parcelle (horizons 2040 et 2050) : le profil est décalé selon les
 * niveaux TRACC de Météo-France (moins le réchauffement déjà observé), puis le moteur reclasse les associations pour voir lesquelles
 * gagnent ou perdent leur place.
 */
import { recommendCrops } from "./matcher";
import type { AssociationRecommendation, ParcelProfile } from "./types";

export type ClimateHorizon = "2040" | "2050";

export interface ProjectedAssociationDelta {
  id: string;
  name: string;
  todayScore: number;
  futureScore: number;
  scoreDelta: number;
  todayRank: number | null;
  futureRank: number | null;
  todayIrrigationMm: number;
  futureIrrigationMm: number;
  irrigationDeltaMm: number;
  estimatedLer: { min: number; max: number };
  speciesNames: string[];
}

export interface ClimateProjectionComparison {
  horizon: ClimateHorizon;
  scenarioLabel: string;
  /** Période du climat actuel, source des deltas et réchauffement appliqué à la parcelle. */
  referenceLabel: string;
  /** Réchauffement annuel appliqué au climat récent de la parcelle (°C). */
  warmingVsTodayC: number;
  climateDeltas: {
    todayMeanTempC: number;
    futureMeanTempC: number;
    todaySummerRainMm: number;
    futureSummerRainMm: number;
    todaySummerDeficitMm: number;
    futureSummerDeficitMm: number;
    todayHeatDays: number;
    futureHeatDays: number;
    todayFrostDays: number;
    futureFrostDays: number;
    todayDryDaysMax: number;
    futureDryDaysMax: number;
  };
  todayTop3: ProjectedAssociationDelta[];
  futureTop3: ProjectedAssociationDelta[];
  risingAssociations: ProjectedAssociationDelta[];
  decliningAssociations: ProjectedAssociationDelta[];
  adaptationSummary: string;
}

/**
 * Valeur saisonnière d'un mois (0 = janvier) : hiver = décembre à février, été = juin à août,
 * le reste en intersaison (découpage météorologique utilisé par DRIAS).
 */
function bySeason(monthIdx: number, winter: number, summer: number, springAutumn: number): number {
  if (monthIdx === 11 || monthIdx === 0 || monthIdx === 1) return winter;
  if (monthIdx >= 5 && monthIdx <= 7) return summer;
  return springAutumn;
}

/** Deltas et facteurs climatiques d'un horizon (températures, pluies, ETP, jours extrêmes). */
interface ProjectionConfig {
  tempWinterDelta: number;
  tempSpringAutumnDelta: number;
  tempSummerDelta: number;
  summerRainFactor: number;
  springAutumnRainFactor: number;
  winterRainFactor: number;
  etpFactor: number;
  heatDaysAdd: number;
  frostFactor: number;
  dryDaysAdd: number;
  droughtMult: number;
}
/*
 * Référence des deltas : le profil Soildata décrit le climat récent (moyenne des dix dernières
 * années complètes, soit 2016-2025). La TRACC donne des niveaux de réchauffement par rapport au
 * début du XXe siècle : appliquer ces niveaux tels quels au climat récent compterait deux fois le
 * réchauffement déjà observé. On n'applique donc que la part restant à venir depuis 2016-2025.
 *
 * Sources lues :
 * - SDES, « Chiffres clés du climat », édition 2025, page « Scénarios et projections climatiques »
 *   (https://www.statistiques.developpement-durable.gouv.fr/edition-numerique/chiffres-cles-du-climat/fr/4-scenarios-et-projections-climatiques),
 *   tableau TRACC, source Météo-France 2024 : France métropolitaine +2,7 °C en 2050 (réf. 1900-1930),
 *   soit +2,1 °C (réf. 1976-2005) ; cumul annuel de pluie +4 %, cumul estival -8 % (réf. 1976-2005).
 * - Ministère de la Transition écologique, page TRACC
 *   (https://www.ecologie.gouv.fr/politiques-publiques/trajectoire-rechauffement-reference-ladaptation-changement-climatique-tracc) :
 *   +2 °C en 2030, +2,7 °C en 2050, +4 °C en 2100 par rapport à l'ère préindustrielle.
 * - Météo-France, « Les chiffres clés du changement climatique » (16/12/2025)
 *   (https://meteofrance.com/changement-climatique/les-chiffres-cles-du-changement-climatique) :
 *   France hexagonale et Corse déjà réchauffées de +1,9 °C depuis 1900.
 * - Météo-France, « Quel climat futur dans les Hauts-de-France ? » (13/05/2026)
 *   (https://meteofrance.com/changement-climatique/quel-climat-futur-dans-les-hauts-de-france),
 *   horizon 2050 de la TRACC, réf. 1976-2005 : région +1,9 °C (été +2,0 à +2,2 °C, hiver +1,6 à
 *   +1,8 °C), pluies d'été environ -6 %, pluies d'hiver environ +20 % ; région déjà réchauffée de
 *   +1,4 °C sur 2016-2025 par rapport à 1976-2005. Encadré national : été +2,4 °C, hiver +1,9 °C.
 */

/** Niveau TRACC France 2030 par rapport au préindustriel (°C). Source : ministère, page TRACC. */
export const TRACC_FRANCE_2030_C = 2.0;
/** Niveau TRACC France 2050 par rapport au préindustriel (°C). Source : SDES 2025 et ministère. */
export const TRACC_FRANCE_2050_C = 2.7;
/** Niveau TRACC France 2100 par rapport au préindustriel (°C), pour mémoire. Source : SDES 2025. */
export const TRACC_FRANCE_2100_C = 4.0;
/**
 * Réchauffement France déjà observé depuis 1900 (°C). Source : Météo-France, chiffres clés,
 * 16/12/2025 (+1,9 °C). L'ancienne valeur (+1,7 °C, année 2023) sous-estimait le climat récent
 * et surestimait le réchauffement restant (+1,0 °C au lieu de +0,8 °C).
 */
export const OBSERVED_FRANCE_WARMING_C = 1.9;

/**
 * Jeu de deltas régional, à l'horizon 2050 de la TRACC, exprimé par rapport à 1976-2005.
 * `observedC` est le réchauffement déjà acquis sur 2016-2025 par rapport à 1976-2005.
 */
interface RegionalTracc2050 {
  id: "france" | "hauts_de_france";
  label: string;
  annualC: number;
  summerC: number;
  winterC: number;
  observedC: number;
  summerRainChange: number;
  /** Variation des pluies d'hiver ; null si aucune valeur régionale n'est sourcée. */
  winterRainChange: number | null;
}

/**
 * France (médiane nationale). Annuel et pluies : SDES 2025. Saisons : encadré national de la
 * page Hauts-de-France de Météo-France. Réchauffement déjà acquis : 2,1 - (2,7 - 1,9) = 1,3 °C
 * (déduit des sources ci-dessus, pas lu tel quel).
 */
const FRANCE_2050: RegionalTracc2050 = {
  id: "france",
  label: "France métropolitaine (médiane nationale)",
  annualC: 2.1,
  summerC: 2.4,
  winterC: 1.9,
  observedC: 2.1 - (TRACC_FRANCE_2050_C - OBSERVED_FRANCE_WARMING_C),
  summerRainChange: -0.08,
  // HYPOTHÈSE : sans valeur hivernale nationale, la hausse annuelle médiane (+4 %) sert
  // d'ordre de grandeur pour l'hiver au nord de 45,2°N.
  winterRainChange: null,
};

/** Hauts-de-France : valeurs régionales Météo-France (milieu des fourchettes été et hiver). */
const HAUTS_DE_FRANCE_2050: RegionalTracc2050 = {
  id: "hauts_de_france",
  label: "Hauts-de-France (valeurs régionales Météo-France)",
  annualC: 1.9,
  summerC: 2.1,
  winterC: 1.7,
  observedC: 1.4,
  summerRainChange: -0.06,
  winterRainChange: 0.2,
};

/** Hausse annuelle médiane des pluies en 2050, réf. 1976-2005. Source : SDES 2025. */
const ANNUAL_RAIN_CHANGE_2050_VS_1976_2005 = 0.04;

/**
 * HYPOTHÈSE (emprise) : rectangle approchant les Hauts-de-France (49,2 à 51,1°N, 1,5 à 4,3°E).
 * Il laisse de côté l'extrême sud de l'Oise et de l'Aisne et peut inclure quelques communes
 * voisines de Normandie ; le profil ne porte pas de code région.
 */
function isHautsDeFrance(lat: number, lon: number): boolean {
  return lat >= 49.2 && lat <= 51.1 && lon >= 1.5 && lon <= 4.3;
}

function regionFor(profile: ParcelProfile): RegionalTracc2050 {
  const { lat, lon } = profile.parcel;
  return isHautsDeFrance(lat, lon) ? HAUTS_DE_FRANCE_2050 : FRANCE_2050;
}

/**
 * Niveau TRACC France à l'horizon, par rapport au préindustriel. 2040 n'est pas un jalon TRACC :
 * HYPOTHÈSE, interpolation linéaire entre 2030 (+2 °C) et 2050 (+2,7 °C), soit +2,35 °C.
 */
export function traccLevelC(horizon: ClimateHorizon): number {
  return horizon === "2050" ? TRACC_FRANCE_2050_C : (TRACC_FRANCE_2030_C + TRACC_FRANCE_2050_C) / 2;
}

/**
 * Part du chemin restant d'aujourd'hui à 2050 déjà parcourue à l'horizon : 1 en 2050 ;
 * 2040 : (2,35 - 1,9) / (2,7 - 1,9) ≈ 0,56. HYPOTHÈSE : même fraction pour toutes les régions.
 */
function horizonFraction(horizon: ClimateHorizon): number {
  return (traccLevelC(horizon) - OBSERVED_FRANCE_WARMING_C) / (TRACC_FRANCE_2050_C - OBSERVED_FRANCE_WARMING_C);
}

/**
 * Réchauffement moyen annuel à appliquer au climat récent (2016-2025), France entière :
 * niveau TRACC moins le réchauffement déjà observé. 2050 : 2,7 - 1,9 = +0,8 °C ;
 * 2040 : 2,35 - 1,9 = +0,45 °C.
 */
export function warmingVsTodayC(horizon: ClimateHorizon): number {
  return Math.round((traccLevelC(horizon) - OBSERVED_FRANCE_WARMING_C) * 100) / 100;
}

/**
 * Réchauffement à appliquer au climat récent pour une parcelle : réchauffement 2050 de sa région
 * (réf. 1976-2005) moins le réchauffement déjà acquis sur 2016-2025, ramené à l'horizon.
 * Hauts-de-France 2050 : 1,9 - 1,4 = +0,5 °C ; ailleurs : +0,8 °C.
 */
export function regionalWarmingVsTodayC(profile: ParcelProfile, horizon: ClimateHorizon): number {
  const r = regionFor(profile);
  return Math.round((r.annualC - r.observedC) * horizonFraction(horizon) * 100) / 100;
}

/*
 * HYPOTHÈSE À CONFIRMER (DRIAS-Eau, Explore2) : sensibilité de l'ETP à la température de
 * 3 % par °C, ordre de grandeur de la formule de Penman-Monteith. Aucune valeur chiffrée
 * d'ETP au niveau +2,7 °C n'a été trouvée dans les sources ci-dessus. La température ne
 * modifie l'ETP qu'ici : le moteur lit ensuite l'ETP (ou l'ET0 mensuelle) sans la recalculer
 * depuis la température, il n'y a donc pas de double comptage.
 */
const ETP_SENSITIVITY_PER_C = 0.03;

/*
 * HYPOTHÈSE NON SOURCÉE (jours chauds, gel, jours secs, sécheresses) : l'ancien calibrage
 * d'équipe, prévu pour un delta d'environ 2,3 °C au nord, est ramené linéairement au delta réel.
 * Valeurs par °C : jours chauds +4,3 (nord) / +6,9 (sud de 45,2°N), jours de gel -17 %,
 * jours secs consécutifs +4,3 / +6,0, fréquence des sécheresses +30 %. Pour comparaison, Météo-France
 * donne en Hauts-de-France 1 à 2 jours au-dessus de 35 °C en 2050 (presque aucun en 1976-2005).
 */
const EXTREMES_PER_C = {
  heatDaysNorth: 4.3,
  heatDaysSouth: 6.9,
  frostLoss: 0.17,
  dryDaysNorth: 4.3,
  dryDaysSouth: 6.0,
  droughtIncrease: 0.3,
};

/**
 * HYPOTHÈSE : part de l'ETP annuelle tombant de juin à août, utilisée seulement quand le profil
 * n'a pas d'ET0 mensuelle (ordre de grandeur pour le nord de la France).
 */
const SUMMER_ETP_SHARE_FALLBACK = 0.43;

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Paramètres de l'horizon, appliqués au climat récent.
 * - Températures : écart saisonnier de la région (été, hiver ; intersaison déduite pour garder la
 *   moyenne annuelle) multiplié par la part restant à venir (annuel restant / annuel 2050).
 * - Pluies : HYPOTHÈSE, variations proportionnelles au réchauffement (principe des niveaux de
 *   réchauffement de la TRACC), avec la même part restant à venir.
 * - Le sud de 45,2°N garde des extrêmes plus marqués et pas d'humidification hivernale (DRIAS,
 *   Explore2 : hausse des pluies d'hiver plus nette au nord, faible ou incertaine au sud).
 */
function projectionConfig(profile: ParcelProfile, horizon: ClimateHorizon): ProjectionConfig {
  const isSouth = profile.parcel.lat < 45.2;
  const r = regionFor(profile);
  const dT = regionalWarmingVsTodayC(profile, horizon);
  const share = dT / r.annualC;
  // Intersaison : 3 × hiver + 6 × intersaison + 3 × été = 12 × annuel.
  const springAutumnC = (12 * r.annualC - 3 * r.winterC - 3 * r.summerC) / 6;
  const winterRainChange = r.winterRainChange ?? ANNUAL_RAIN_CHANGE_2050_VS_1976_2005;
  return {
    tempWinterDelta: round3(r.winterC * share),
    tempSpringAutumnDelta: round3(springAutumnC * share),
    tempSummerDelta: round3(r.summerC * share),
    summerRainFactor: round3(1 + r.summerRainChange * share),
    springAutumnRainFactor: 1,
    winterRainFactor: isSouth ? 1 : round3(1 + winterRainChange * share),
    etpFactor: round3(1 + ETP_SENSITIVITY_PER_C * dT),
    heatDaysAdd: (isSouth ? EXTREMES_PER_C.heatDaysSouth : EXTREMES_PER_C.heatDaysNorth) * dT,
    frostFactor: round3(1 - EXTREMES_PER_C.frostLoss * dT),
    dryDaysAdd: (isSouth ? EXTREMES_PER_C.dryDaysSouth : EXTREMES_PER_C.dryDaysNorth) * dT,
    droughtMult: round3(1 + EXTREMES_PER_C.droughtIncrease * dT),
  };
}

const fmtC = (v: number) => v.toFixed(1).replace(".", ",");

/** Libellé du scénario, avec sa référence explicite (France entière). */
export function scenarioLabel(horizon: ClimateHorizon): string {
  return horizon === "2050"
    ? `2050, scénario TRACC (+2,7 °C par rapport au préindustriel, soit environ +${fmtC(warmingVsTodayC("2050"))} °C par rapport à 2016-2025)`
    : `2040, interpolé entre les jalons TRACC 2030 et 2050 (environ +2,35 °C par rapport au préindustriel, soit environ +${fmtC(warmingVsTodayC("2040"))} °C par rapport à 2016-2025)`;
}

/** Référence affichée : climat actuel, source des deltas et réchauffement appliqué à la parcelle. */
export function referenceLabel(profile: ParcelProfile, horizon: ClimateHorizon): string {
  const r = regionFor(profile);
  const period = (profile.climate as { reference_period?: string | null }).reference_period?.replace("–", "-") ?? "2016-2025";
  return `Aujourd'hui : moyenne ${period} de la parcelle. Horizon ${horizon} : deltas ${r.label}, soit +${fmtC(regionalWarmingVsTodayC(profile, horizon))} °C par rapport à 2016-2025.`;
}

type Temperatures = ParcelProfile["climate"]["temperatures"];
type Precipitation = ParcelProfile["climate"]["precipitation"];
type Evapotranspiration = ParcelProfile["climate"]["evapotranspiration"];

/** Températures projetées : moyennes mensuelles décalées par saison, extrêmes, degrés-jours, jours chauds. */
function projectTemperatures(profile: ParcelProfile, cfg: ProjectionConfig): Temperatures {
  const temps = profile.climate.temperatures;
  const monthlyTemps = temps.monthly_mean_c ?? [];
  const nextMonthlyTemps = monthlyTemps.map((t, idx) => {
    if (t == null) return null;
    const delta = bySeason(idx, cfg.tempWinterDelta, cfg.tempSummerDelta, cfg.tempSpringAutumnDelta);
    return Math.round((t + delta) * 10) / 10;
  });

  // Moyenne annuelle = moyenne actuelle + delta annuel moyen (moyenne des 12 deltas mensuels).
  // On part de la moyenne annuelle du profil, et non de la moyenne des mois projetés, pour que
  // l'écart affiché soit exactement le delta appliqué, même si les deux sources diffèrent.
  const annualDelta = (3 * cfg.tempWinterDelta + 6 * cfg.tempSpringAutumnDelta + 3 * cfg.tempSummerDelta) / 12;
  const validMonthlyTemps = monthlyTemps.filter((t): t is number => t != null);
  const baseAnnualT =
    temps.annual_mean_c ??
    (validMonthlyTemps.length === 12 ? validMonthlyTemps.reduce((a, b) => a + b, 0) / 12 : 12);
  const nextAnnualMeanT = Math.round((baseAnnualT + annualDelta) * 10) / 10;

  const baseHeat = temps.heat_days_per_year ?? 6;

  return {
    ...temps,
    annual_mean_c: nextAnnualMeanT,
    max_extreme_c: temps.max_extreme_c != null ? Math.round((temps.max_extreme_c + cfg.tempSummerDelta) * 10) / 10 : null,
    min_extreme_c: temps.min_extreme_c != null ? Math.round((temps.min_extreme_c + cfg.tempWinterDelta) * 10) / 10 : null,
    growing_degree_days_base10:
      temps.growing_degree_days_base10 != null
        ? Math.round(temps.growing_degree_days_base10 + cfg.tempSummerDelta * 140)
        : null,
    gdd_winter_crops:
      temps.gdd_winter_crops != null ? Math.round(temps.gdd_winter_crops + cfg.tempSpringAutumnDelta * 160) : null,
    heat_days_per_year: Math.round((baseHeat + cfg.heatDaysAdd) * 10) / 10,
    monthly_mean_c: nextMonthlyTemps,
  };
}

/**
 * Pluies projetées : cumuls mensuels modulés par saison, puis cumuls saisonniers et annuel
 * (somme des mois si la série est complète, sinon cumuls saisonniers du profil corrigés).
 */
function projectPrecipitation(
  profile: ParcelProfile,
  cfg: ProjectionConfig,
): { precipitation: Precipitation; summerRain: number; annualRain: number } {
  const precipitation = profile.climate.precipitation;
  const monthlyRain = precipitation.monthly_mm ?? [];
  const nextMonthlyRain = monthlyRain.map((r, idx) => {
    const factor = bySeason(idx, cfg.winterRainFactor, cfg.summerRainFactor, cfg.springAutumnRainFactor);
    return Math.round(r * factor * 10) / 10;
  });

  const sumIdx = (indices: number[], fallback: number) =>
    nextMonthlyRain.length === 12
      ? Math.round(indices.reduce((a, i) => a + nextMonthlyRain[i], 0))
      : fallback;

  const seasonal = precipitation.seasonal_mm;
  const springRain = sumIdx([2, 3, 4], Math.round((seasonal.spring ?? 180) * cfg.springAutumnRainFactor));
  const summerRain = sumIdx([5, 6, 7], Math.round((seasonal.summer ?? 150) * cfg.summerRainFactor));
  const autumnRain = sumIdx([8, 9, 10], Math.round((seasonal.autumn ?? 200) * cfg.springAutumnRainFactor));
  const winterRain = sumIdx([11, 0, 1], Math.round((seasonal.winter ?? 190) * cfg.winterRainFactor));
  const nextAnnualRain =
    nextMonthlyRain.length === 12
      ? Math.round(nextMonthlyRain.reduce((a, b) => a + b, 0))
      : springRain + summerRain + autumnRain + winterRain;

  return {
    precipitation: {
      ...precipitation,
      annual_mm: nextAnnualRain,
      seasonal_mm: {
        spring: springRain,
        summer: summerRain,
        autumn: autumnRain,
        winter: winterRain,
      },
      monthly_mm: nextMonthlyRain,
    },
    summerRain,
    annualRain: nextAnnualRain,
  };
}

/**
 * Évapotranspiration projetée : ETP annuelle et ET0 mensuelle relevées du même facteur,
 * déficit estival creusé par la hausse d'ETP d'été et la perte de pluie estivale.
 */
function projectEvapotranspiration(
  profile: ParcelProfile,
  cfg: ProjectionConfig,
  summerRain: number,
  nextAnnualRain: number,
): Evapotranspiration {
  const evapo = profile.climate.evapotranspiration;
  const baseEtp = evapo.annual_etp_mm ?? 850;
  const nextEtp = Math.round(baseEtp * cfg.etpFactor);
  // L'ET0 mensuelle (Open-Meteo), lue en priorité par le bilan hydrique, doit suivre la même
  // hausse que l'ETP annuelle : sinon la projection n'atteint pas le déficit FAO-56.
  const baseMonthlyEt0 = (evapo as { monthly_et0_mm?: number[] }).monthly_et0_mm;
  const nextMonthlyEt0 = Array.isArray(baseMonthlyEt0)
    ? baseMonthlyEt0.map((v) => (v != null && Number.isFinite(v) ? Math.round(v * cfg.etpFactor * 10) / 10 : v))
    : undefined;
  const baseSummerDeficit = evapo.summer_deficit_mm ?? 200;
  // Hausse d'ETP d'été (juin à août, comme le déficit Soildata) : lue sur l'ET0 mensuelle si
  // elle existe, sinon part estivale forfaitaire de l'ETP annuelle (hypothèse).
  const baseSummerEt0 =
    Array.isArray(baseMonthlyEt0) && baseMonthlyEt0.length === 12 && [5, 6, 7].every((i) => Number.isFinite(baseMonthlyEt0[i]))
      ? baseMonthlyEt0[5] + baseMonthlyEt0[6] + baseMonthlyEt0[7]
      : baseEtp * SUMMER_ETP_SHARE_FALLBACK;
  const summerEtpIncrease = Math.round(baseSummerEt0 * (cfg.etpFactor - 1));
  const oldSummerRain = profile.climate.precipitation.seasonal_mm.summer ?? summerRain;
  const summerRainLoss = Math.max(0, Math.round(oldSummerRain - summerRain));
  const nextSummerDeficit = Math.round(baseSummerDeficit + summerEtpIncrease + summerRainLoss);

  const baseDry = evapo.max_consecutive_dry_days ?? 22;

  return {
    ...evapo,
    annual_etp_mm: nextEtp,
    ...(nextMonthlyEt0 ? { monthly_et0_mm: nextMonthlyEt0 } : {}),
    water_balance_mm: nextAnnualRain - nextEtp,
    summer_deficit_mm: nextSummerDeficit,
    drought_events_per_year:
      evapo.drought_events_per_year != null
        ? Math.round(evapo.drought_events_per_year * cfg.droughtMult * 10) / 10
        : null,
    max_consecutive_dry_days: Math.round(baseDry + cfg.dryDaysAdd),
  };
}

/**
 * Applique les deltas TRACC (Météo-France) au climat récent d'un profil Soildata (2016-2025) :
 * - 2050 : +2,7 °C par rapport au préindustriel, soit +0,8 °C par rapport à 2016-2025
 *   (+0,5 °C en Hauts-de-France, valeurs régionales Météo-France)
 * - 2040 : +2,35 °C (interpolé), soit +0,45 °C par rapport à 2016-2025 (+0,28 °C en Hauts-de-France)
 * Voir projectionConfig pour les sources et les hypothèses.
 */
export function projectParcelClimate(
  profile: ParcelProfile,
  horizon: ClimateHorizon,
): ParcelProfile {
  const cfg = projectionConfig(profile, horizon);

  const temperatures = projectTemperatures(profile, cfg);
  const { precipitation, summerRain, annualRain } = projectPrecipitation(profile, cfg);
  const baseFrost = profile.climate.frost.frost_days_per_year ?? 35;

  return {
    ...profile,
    climate: {
      ...profile.climate,
      temperatures,
      frost: {
        ...profile.climate.frost,
        frost_days_per_year: Math.round(baseFrost * cfg.frostFactor),
      },
      precipitation,
      evapotranspiration: projectEvapotranspiration(profile, cfg, summerRain, annualRain),
    },
  };
}

/** Association classée, avec son rang (1 = meilleure). */
type RankedAssociation = { assoc: AssociationRecommendation; rank: number };

/** Index des associations recommandées par identifiant, avec leur rang. */
function rankById(associations: AssociationRecommendation[]): Map<string, RankedAssociation> {
  const map = new Map<string, RankedAssociation>();
  associations.forEach((a, idx) => map.set(a.id, { assoc: a, rank: idx + 1 }));
  return map;
}

/** Évolution d'une association entre aujourd'hui et l'horizon (score, rang, irrigation). */
function buildAssociationDelta(
  id: string,
  todayMap: Map<string, RankedAssociation>,
  futureMap: Map<string, RankedAssociation>,
): ProjectedAssociationDelta | null {
  const t = todayMap.get(id);
  const f = futureMap.get(id);
  const base = f?.assoc ?? t?.assoc;
  if (!base) return null;
  const todayScore = t?.assoc.score ?? base.score;
  const futureScore = f?.assoc.score ?? base.score;
  const todayIrr = Math.round(t?.assoc.irrigation_needed_mm ?? 0);
  const futureIrr = Math.round(f?.assoc.irrigation_needed_mm ?? 0);
  return {
    id: base.id,
    name: base.name,
    todayScore,
    futureScore,
    scoreDelta: futureScore - todayScore,
    todayRank: t?.rank ?? null,
    futureRank: f?.rank ?? null,
    todayIrrigationMm: todayIrr,
    futureIrrigationMm: futureIrr,
    irrigationDeltaMm: futureIrr - todayIrr,
    estimatedLer: base.estimated_ler,
    speciesNames: base.species.map((s) => s.common_name),
  };
}

/** Écart de climat entre le profil actuel et le profil projeté, avec des valeurs par défaut. */
function buildClimateDeltas(
  profile: ParcelProfile,
  projectedProfile: ParcelProfile,
): ClimateProjectionComparison["climateDeltas"] {
  return {
    todayMeanTempC: profile.climate.temperatures.annual_mean_c ?? 12,
    futureMeanTempC: projectedProfile.climate.temperatures.annual_mean_c ?? 14,
    todaySummerRainMm: profile.climate.precipitation.seasonal_mm.summer ?? 150,
    futureSummerRainMm: projectedProfile.climate.precipitation.seasonal_mm.summer ?? 120,
    todaySummerDeficitMm: profile.climate.evapotranspiration.summer_deficit_mm ?? 200,
    futureSummerDeficitMm: projectedProfile.climate.evapotranspiration.summer_deficit_mm ?? 260,
    todayHeatDays: Math.round(profile.climate.temperatures.heat_days_per_year ?? 6),
    futureHeatDays: Math.round(projectedProfile.climate.temperatures.heat_days_per_year ?? 14),
    todayFrostDays: Math.round(profile.climate.frost.frost_days_per_year ?? 35),
    futureFrostDays: Math.round(projectedProfile.climate.frost.frost_days_per_year ?? 22),
    todayDryDaysMax: Math.round(profile.climate.evapotranspiration.max_consecutive_dry_days ?? 22),
    futureDryDaysMax: Math.round(projectedProfile.climate.evapotranspiration.max_consecutive_dry_days ?? 32),
  };
}

/** Associations qui gagnent (score ou rang) : les 3 plus fortes hausses. */
function selectRising(allDeltas: ProjectedAssociationDelta[]): ProjectedAssociationDelta[] {
  return [...allDeltas]
    .filter((d) => d.scoreDelta > 0 || (d.futureRank != null && d.todayRank != null && d.futureRank < d.todayRank))
    .sort((a, b) => b.scoreDelta - a.scoreDelta || (a.futureRank ?? 99) - (b.futureRank ?? 99))
    .slice(0, 3);
}

/** Associations qui perdent des points : les 3 plus fortes baisses. */
function selectDeclining(allDeltas: ProjectedAssociationDelta[]): ProjectedAssociationDelta[] {
  return [...allDeltas]
    .filter((d) => d.scoreDelta < 0)
    .sort((a, b) => a.scoreDelta - b.scoreDelta)
    .slice(0, 3);
}

/** Phrase de synthèse : hausse de température, déficit estival et association en tête à l'horizon. */
function buildAdaptationSummary(
  horizon: ClimateHorizon,
  deltas: ClimateProjectionComparison["climateDeltas"],
  leaderFuture: ProjectedAssociationDelta | undefined,
): string {
  const { todayMeanTempC: todayT, futureMeanTempC: futureT } = deltas;
  const { todaySummerDeficitMm: todayDef, futureSummerDeficitMm: futureDef } = deltas;
  if (!leaderFuture) return `Simulation TRACC ${horizon} calculée sur la parcelle.`;
  const dT = Math.round((futureT - todayT) * 10) / 10;
  const dDef = futureDef - todayDef;
  const climate = `À l'horizon ${horizon}, la hausse de température (${dT > 0 ? "+" : ""}${dT.toFixed(1).replace(".", ",")} °C) et le creusement du déficit estival (${dDef > 0 ? "+" : ""}${dDef} mm)`;
  const lead = `« ${leaderFuture.name} » (${leaderFuture.futureScore}/100)`;
  // Une association qui demande de l'irrigation n'est pas présentée comme adaptée en sec.
  return leaderFuture.futureIrrigationMm > 0
    ? `${climate} modifient le classement : ${lead} arrive en tête, mais demande environ ${leaderFuture.futureIrrigationMm} mm d'irrigation et n'est pas adaptée sans irrigation.`
    : `${climate} favorisent les associations sobres en eau d'été comme ${lead}.`;
}

/**
 * Compare les associations optimales aujourd'hui vs à l'horizon 2040 ou 2050 (TRACC)
 * sur la même parcelle pour guider l'adaptation au changement climatique.
 */
export function compareClimateHorizons(
  profile: ParcelProfile,
  horizon: ClimateHorizon = "2050",
  options: { irrigated?: boolean; includeNiche?: boolean; phOverride?: number | null } = {},
): ClimateProjectionComparison {
  const projectedProfile = projectParcelClimate(profile, horizon);
  const todayRes = recommendCrops(profile, "rendement", options);
  const futureRes = recommendCrops(projectedProfile, "rendement", options);

  const todayMap = rankById(todayRes.top_associations);
  const futureMap = rankById(futureRes.top_associations);
  const deltasFor = (associations: AssociationRecommendation[]) =>
    associations
      .map((a) => buildAssociationDelta(a.id, todayMap, futureMap))
      .filter((d): d is ProjectedAssociationDelta => Boolean(d));

  const todayTop3 = deltasFor(todayRes.top_associations.slice(0, 3));
  const futureTop3 = deltasFor(futureRes.top_associations.slice(0, 3));

  const allIds = new Set([...todayMap.keys(), ...futureMap.keys()]);
  const allDeltas = Array.from(allIds)
    .map((id) => buildAssociationDelta(id, todayMap, futureMap))
    .filter((d): d is ProjectedAssociationDelta => Boolean(d));

  const climateDeltas = buildClimateDeltas(profile, projectedProfile);

  return {
    horizon,
    scenarioLabel: scenarioLabel(horizon),
    referenceLabel: referenceLabel(profile, horizon),
    warmingVsTodayC: regionalWarmingVsTodayC(profile, horizon),
    climateDeltas,
    todayTop3,
    futureTop3,
    risingAssociations: selectRising(allDeltas),
    decliningAssociations: selectDeclining(allDeltas),
    adaptationSummary: buildAdaptationSummary(horizon, climateDeltas, futureTop3[0]),
  };
}
