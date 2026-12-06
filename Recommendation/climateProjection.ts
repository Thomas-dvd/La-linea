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
 * Applique les deltas climatiques DRIAS / TRACC (Météo-France) à un profil Soildata :
 * - 2040 : niveau +2 °C TRACC France
 * - 2050 : niveau +2,7 °C TRACC France
 * Modulés légèrement selon la latitude (réchauffement et assèchement estival plus marqués au sud de 45°N).
 */
/**
 * Valeur saisonnière d'un mois (0 = janvier) : hiver = décembre à février, été = juin à août,
 * le reste en intersaison (découpage météorologique utilisé par DRIAS).
 */
function bySeason(monthIdx: number, winter: number, summer: number, springAutumn: number): number {
  if (monthIdx === 11 || monthIdx === 0 || monthIdx === 1) return winter;
  if (monthIdx >= 5 && monthIdx <= 7) return summer;
  return springAutumn;
}

export function projectParcelClimate(
  profile: ParcelProfile,
  horizon: ClimateHorizon,
): ParcelProfile {
  const isSouth = profile.parcel.lat < 45.2;
  const southBoost = isSouth ? 1.12 : 1.0;

  const cfg =
    horizon === "2040"
      ? {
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
        }
      : {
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

  const monthlyTemps = profile.climate.temperatures.monthly_mean_c ?? [];
  const nextMonthlyTemps = monthlyTemps.map((t, idx) => {
    if (t == null) return null;
    const delta = bySeason(idx, cfg.tempWinterDelta, cfg.tempSummerDelta, cfg.tempSpringAutumnDelta);
    return Math.round((t + delta) * 10) / 10;
  });

  const monthlyRain = profile.climate.precipitation.monthly_mm ?? [];
  const nextMonthlyRain = monthlyRain.map((r, idx) => {
    const factor = bySeason(idx, cfg.winterRainFactor, cfg.summerRainFactor, cfg.springAutumnRainFactor);
    return Math.round(r * factor * 10) / 10;
  });

  const validMonthlyTemps = nextMonthlyTemps.filter((t): t is number => t != null);
  const nextAnnualMeanT =
    validMonthlyTemps.length === 12
      ? Math.round((validMonthlyTemps.reduce((a, b) => a + b, 0) / 12) * 10) / 10
      : Math.round(((profile.climate.temperatures.annual_mean_c ?? 12) + cfg.tempSpringAutumnDelta) * 10) / 10;

  const sumIdx = (indices: number[], fallback: number) =>
    nextMonthlyRain.length === 12
      ? Math.round(indices.reduce((a, i) => a + nextMonthlyRain[i], 0))
      : fallback;

  const springRain = sumIdx([2, 3, 4], Math.round((profile.climate.precipitation.seasonal_mm.spring ?? 180) * cfg.springAutumnRainFactor));
  const summerRain = sumIdx([5, 6, 7], Math.round((profile.climate.precipitation.seasonal_mm.summer ?? 150) * cfg.summerRainFactor));
  const autumnRain = sumIdx([8, 9, 10], Math.round((profile.climate.precipitation.seasonal_mm.autumn ?? 200) * cfg.springAutumnRainFactor));
  const winterRain = sumIdx([11, 0, 1], Math.round((profile.climate.precipitation.seasonal_mm.winter ?? 190) * cfg.winterRainFactor));
  const nextAnnualRain =
    nextMonthlyRain.length === 12
      ? Math.round(nextMonthlyRain.reduce((a, b) => a + b, 0))
      : springRain + summerRain + autumnRain + winterRain;

  const baseEtp = profile.climate.evapotranspiration.annual_etp_mm ?? 850;
  const nextEtp = Math.round(baseEtp * cfg.etpFactor);
  // L'ET0 mensuelle (Open-Meteo), lue en priorité par le bilan hydrique, doit suivre la même
  // hausse que l'ETP annuelle : sinon la projection n'atteint pas le déficit FAO-56.
  const baseMonthlyEt0 = (profile.climate.evapotranspiration as { monthly_et0_mm?: number[] }).monthly_et0_mm;
  const nextMonthlyEt0 = Array.isArray(baseMonthlyEt0)
    ? baseMonthlyEt0.map((v) => (v != null && Number.isFinite(v) ? Math.round(v * cfg.etpFactor * 10) / 10 : v))
    : undefined;
  const baseSummerDeficit = profile.climate.evapotranspiration.summer_deficit_mm ?? 200;
  const summerEtpIncrease = Math.round(baseEtp * 0.43 * (cfg.etpFactor - 1));
  const oldSummerRain = profile.climate.precipitation.seasonal_mm.summer ?? summerRain;
  const summerRainLoss = Math.max(0, Math.round(oldSummerRain - summerRain));
  const nextSummerDeficit = Math.round(baseSummerDeficit + summerEtpIncrease + summerRainLoss);

  const baseHeat = profile.climate.temperatures.heat_days_per_year ?? 6;
  const baseFrost = profile.climate.frost.frost_days_per_year ?? 35;
  const baseDry = profile.climate.evapotranspiration.max_consecutive_dry_days ?? 22;

  return {
    ...profile,
    climate: {
      ...profile.climate,
      temperatures: {
        ...profile.climate.temperatures,
        annual_mean_c: nextAnnualMeanT,
        max_extreme_c:
          profile.climate.temperatures.max_extreme_c != null
            ? Math.round((profile.climate.temperatures.max_extreme_c + cfg.tempSummerDelta) * 10) / 10
            : null,
        min_extreme_c:
          profile.climate.temperatures.min_extreme_c != null
            ? Math.round((profile.climate.temperatures.min_extreme_c + cfg.tempWinterDelta) * 10) / 10
            : null,
        growing_degree_days_base10:
          profile.climate.temperatures.growing_degree_days_base10 != null
            ? Math.round(profile.climate.temperatures.growing_degree_days_base10 + cfg.tempSummerDelta * 140)
            : null,
        gdd_winter_crops:
          profile.climate.temperatures.gdd_winter_crops != null
            ? Math.round(profile.climate.temperatures.gdd_winter_crops + cfg.tempSpringAutumnDelta * 160)
            : null,
        heat_days_per_year: Math.round((baseHeat + cfg.heatDaysAdd) * 10) / 10,
        monthly_mean_c: nextMonthlyTemps,
      },
      frost: {
        ...profile.climate.frost,
        frost_days_per_year: Math.round(baseFrost * cfg.frostFactor),
      },
      precipitation: {
        ...profile.climate.precipitation,
        annual_mm: nextAnnualRain,
        seasonal_mm: {
          spring: springRain,
          summer: summerRain,
          autumn: autumnRain,
          winter: winterRain,
        },
        monthly_mm: nextMonthlyRain,
      },
      evapotranspiration: {
        ...profile.climate.evapotranspiration,
        annual_etp_mm: nextEtp,
        ...(nextMonthlyEt0 ? { monthly_et0_mm: nextMonthlyEt0 } : {}),
        water_balance_mm: nextAnnualRain - nextEtp,
        summer_deficit_mm: nextSummerDeficit,
        drought_events_per_year:
          profile.climate.evapotranspiration.drought_events_per_year != null
            ? Math.round(profile.climate.evapotranspiration.drought_events_per_year * cfg.droughtMult * 10) / 10
            : null,
        max_consecutive_dry_days: Math.round(baseDry + cfg.dryDaysAdd),
      },
    },
  };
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

  const todayMap = new Map<string, { assoc: AssociationRecommendation; rank: number }>();
  todayRes.top_associations.forEach((a, idx) => todayMap.set(a.id, { assoc: a, rank: idx + 1 }));

  const futureMap = new Map<string, { assoc: AssociationRecommendation; rank: number }>();
  futureRes.top_associations.forEach((a, idx) => futureMap.set(a.id, { assoc: a, rank: idx + 1 }));

  const buildDelta = (id: string): ProjectedAssociationDelta | null => {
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
  };

  const todayTop3 = todayRes.top_associations
    .slice(0, 3)
    .map((a) => buildDelta(a.id))
    .filter((d): d is ProjectedAssociationDelta => Boolean(d));

  const futureTop3 = futureRes.top_associations
    .slice(0, 3)
    .map((a) => buildDelta(a.id))
    .filter((d): d is ProjectedAssociationDelta => Boolean(d));

  const allIds = new Set([...todayMap.keys(), ...futureMap.keys()]);
  const allDeltas = Array.from(allIds)
    .map((id) => buildDelta(id))
    .filter((d): d is ProjectedAssociationDelta => Boolean(d));

  const risingAssociations = [...allDeltas]
    .filter((d) => d.scoreDelta > 0 || (d.futureRank != null && d.todayRank != null && d.futureRank < d.todayRank))
    .sort((a, b) => b.scoreDelta - a.scoreDelta || (a.futureRank ?? 99) - (b.futureRank ?? 99))
    .slice(0, 3);

  const decliningAssociations = [...allDeltas]
    .filter((d) => d.scoreDelta < 0)
    .sort((a, b) => a.scoreDelta - b.scoreDelta)
    .slice(0, 3);

  const todayT = profile.climate.temperatures.annual_mean_c ?? 12;
  const futureT = projectedProfile.climate.temperatures.annual_mean_c ?? 14;
  const todaySumRain = profile.climate.precipitation.seasonal_mm.summer ?? 150;
  const futureSumRain = projectedProfile.climate.precipitation.seasonal_mm.summer ?? 120;
  const todayDef = profile.climate.evapotranspiration.summer_deficit_mm ?? 200;
  const futureDef = projectedProfile.climate.evapotranspiration.summer_deficit_mm ?? 260;

  const leaderFuture = futureTop3[0];
  const adaptationSummary = leaderFuture
    ? `À l'horizon ${horizon}, la hausse de température (+${(futureT - todayT).toFixed(1)} °C) et le creusement du déficit estival (+${futureDef - todayDef} mm) favorisent les associations sobres en eau d'été comme « ${leaderFuture.name} » (${leaderFuture.futureScore}/100).`
    : `Simulation DRIAS ${horizon} calculée sur la parcelle.`;

  return {
    horizon,
    scenarioLabel:
      horizon === "2040" ? "DRIAS / TRACC 2040 (+2 °C)" : "DRIAS / TRACC 2050 (+2,7 °C)",
    climateDeltas: {
      todayMeanTempC: todayT,
      futureMeanTempC: futureT,
      todaySummerRainMm: todaySumRain,
      futureSummerRainMm: futureSumRain,
      todaySummerDeficitMm: todayDef,
      futureSummerDeficitMm: futureDef,
      todayHeatDays: Math.round(profile.climate.temperatures.heat_days_per_year ?? 6),
      futureHeatDays: Math.round(projectedProfile.climate.temperatures.heat_days_per_year ?? 14),
      todayFrostDays: Math.round(profile.climate.frost.frost_days_per_year ?? 35),
      futureFrostDays: Math.round(projectedProfile.climate.frost.frost_days_per_year ?? 22),
      todayDryDaysMax: Math.round(profile.climate.evapotranspiration.max_consecutive_dry_days ?? 22),
      futureDryDaysMax: Math.round(projectedProfile.climate.evapotranspiration.max_consecutive_dry_days ?? 32),
    },
    todayTop3,
    futureTop3,
    risingAssociations,
    decliningAssociations,
    adaptationSummary,
  };
}
