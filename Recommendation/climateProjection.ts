/**
 * Projection climatique d'une parcelle (horizons 2040 et 2050) : le profil est décalé selon les
 * scénarios TRACC de Météo-France, puis le moteur reclasse les associations pour voir lesquelles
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

/** Paramètres TRACC 2040 (+2 °C), renforcés au sud de 45,2°N. */
function config2040(isSouth: boolean, southBoost: number): ProjectionConfig {
  return {
    tempWinterDelta: 1.2 * southBoost,
    tempSpringAutumnDelta: 1.4 * southBoost,
    tempSummerDelta: 1.8 * southBoost,
    summerRainFactor: isSouth ? 0.86 : 0.9,
    springAutumnRainFactor: 0.97,
    winterRainFactor: 1.03,
    etpFactor: isSouth ? 1.14 : 1.11,
    heatDaysAdd: isSouth ? 8 : 5,
    frostFactor: 0.75,
    dryDaysAdd: isSouth ? 7 : 5,
    droughtMult: 1.35,
  };
}

/** Paramètres TRACC 2050 (+2,7 °C), renforcés au sud de 45,2°N. */
function config2050(isSouth: boolean, southBoost: number): ProjectionConfig {
  return {
    tempWinterDelta: 2.0 * southBoost,
    tempSpringAutumnDelta: 2.2 * southBoost,
    tempSummerDelta: 2.9 * southBoost,
    summerRainFactor: isSouth ? 0.76 : 0.82,
    springAutumnRainFactor: 0.94,
    winterRainFactor: 1.06,
    etpFactor: isSouth ? 1.25 : 1.2,
    heatDaysAdd: isSouth ? 16 : 10,
    frostFactor: 0.6,
    dryDaysAdd: isSouth ? 14 : 10,
    droughtMult: 1.7,
  };
}

/**
 * Paramètres de l'horizon : le sud de 45,2°N reçoit un réchauffement et un assèchement
 * estival plus marqués.
 */
function projectionConfig(horizon: ClimateHorizon, isSouth: boolean): ProjectionConfig {
  const southBoost = isSouth ? 1.12 : 1.0;
  return horizon === "2040" ? config2040(isSouth, southBoost) : config2050(isSouth, southBoost);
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

  const validMonthlyTemps = nextMonthlyTemps.filter((t): t is number => t != null);
  const nextAnnualMeanT =
    validMonthlyTemps.length === 12
      ? Math.round((validMonthlyTemps.reduce((a, b) => a + b, 0) / 12) * 10) / 10
      : Math.round(((temps.annual_mean_c ?? 12) + cfg.tempSpringAutumnDelta) * 10) / 10;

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
  const summerEtpIncrease = Math.round(baseEtp * 0.43 * (cfg.etpFactor - 1));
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
 * Applique les deltas climatiques DRIAS / TRACC (Météo-France) à un profil Soildata :
 * - 2040 : niveau +2 °C TRACC France
 * - 2050 : niveau +2,7 °C TRACC France
 * Modulés légèrement selon la latitude (réchauffement et assèchement estival plus marqués au sud de 45°N).
 */
export function projectParcelClimate(
  profile: ParcelProfile,
  horizon: ClimateHorizon,
): ParcelProfile {
  const isSouth = profile.parcel.lat < 45.2;
  const cfg = projectionConfig(horizon, isSouth);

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
  return leaderFuture
    ? `À l'horizon ${horizon}, la hausse de température (+${(futureT - todayT).toFixed(1)} °C) et le creusement du déficit estival (+${futureDef - todayDef} mm) favorisent les associations sobres en eau d'été comme « ${leaderFuture.name} » (${leaderFuture.futureScore}/100).`
    : `Simulation DRIAS ${horizon} calculée sur la parcelle.`;
}

/**
 * Compare les associations optimales aujourd'hui vs à l'horizon DRIAS 2040 ou 2050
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
    scenarioLabel:
      horizon === "2040" ? "DRIAS / TRACC 2040 (+2 °C)" : "DRIAS / TRACC 2050 (+2,7 °C)",
    climateDeltas,
    todayTop3,
    futureTop3,
    risingAssociations: selectRising(allDeltas),
    decliningAssociations: selectDeclining(allDeltas),
    adaptationSummary: buildAdaptationSummary(horizon, climateDeltas, futureTop3[0]),
  };
}
