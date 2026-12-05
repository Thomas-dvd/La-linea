import type { ParcelProfile } from "../programme2/profile";
import { CALENDAR } from "../programme2/faoData";

/**
 * Météo réelle d'une année civile, agrégée par mois. Les 10 dernières années observées servent de
 * scénarios : chaque campagne future est simulée avec chacune d'elles (prévision d'ensemble par
 * années analogues). Le moteur ne prédit pas la météo, il en donne l'éventail plausible.
 */
export interface YearWeather {
  year: number;
  rainMm: number[];
  et0Mm: number[];
  tMean: number[];
}

/** Agrège une série journalière (dates AAAA-MM-JJ) en années complètes, mois par mois. */
export function yearsFromDaily(dates: string[], tmean: number[], rain: number[], et0: number[]): YearWeather[] {
  const by = new Map<number, { days: number; rain: number[]; et0: number[]; t: number[]; tc: number[] }>();
  dates.forEach((d, i) => {
    const y = +d.slice(0, 4);
    const m = +d.slice(5, 7) - 1;
    let acc = by.get(y);
    if (!acc) {
      acc = { days: 0, rain: Array(12).fill(0), et0: Array(12).fill(0), t: Array(12).fill(0), tc: Array(12).fill(0) };
      by.set(y, acc);
    }
    acc.days++;
    if (Number.isFinite(rain[i])) acc.rain[m] += Math.max(0, rain[i]);
    if (Number.isFinite(et0[i])) acc.et0[m] += Math.max(0, et0[i]);
    if (Number.isFinite(tmean[i])) {
      acc.t[m] += tmean[i];
      acc.tc[m]++;
    }
  });
  return [...by.entries()]
    .filter(([, a]) => a.days >= 360 && a.tc.every((c) => c > 20))
    .sort(([a], [b]) => a - b)
    .map(([year, a]) => ({
      year,
      rainMm: a.rain.map((x) => Math.round(x * 10) / 10),
      et0Mm: a.et0.map((x) => Math.round(x * 10) / 10),
      tMean: a.t.map((x, m) => Math.round((x / a.tc[m]) * 10) / 10),
    }));
}

/** La culture traverse-t-elle l'hiver (semis l'automne, récolte l'été suivant) ? */
export function crossesYear(cropId: string): boolean {
  const cal = CALENDAR[cropId];
  return !!cal && cal.sow > cal.harvest;
}

export interface CampaignScenario {
  /** Année de récolte de la campagne analogue */
  harvestYear: number;
  monthly: { rainMm: number[]; et0Mm: number[]; tMean: number[] };
}

/**
 * Campagnes analogues pour une culture : pour une culture d'hiver, les mois de semis viennent de
 * l'automne de l'année précédente et le reste de l'année de récolte. Renvoie autant de scénarios
 * que de campagnes complètes dans la série.
 */
export function campaignScenarios(years: YearWeather[], cropId: string): CampaignScenario[] {
  const cal = CALENDAR[cropId];
  const byYear = new Map(years.map((y) => [y.year, y]));
  const out: CampaignScenario[] = [];
  for (const y of years) {
    if (!cal || cal.sow <= cal.harvest) {
      out.push({ harvestYear: y.year, monthly: { rainMm: y.rainMm, et0Mm: y.et0Mm, tMean: y.tMean } });
      continue;
    }
    const prev = byYear.get(y.year - 1);
    if (!prev) continue;
    // Mois d'automne (semis → décembre) pris l'année précédente
    const pick = (cur: number[], before: number[]) => cur.map((v, m) => (m + 1 >= cal.sow ? before[m] : v));
    out.push({
      harvestYear: y.year,
      monthly: { rainMm: pick(y.rainMm, prev.rainMm), et0Mm: pick(y.et0Mm, prev.et0Mm), tMean: pick(y.tMean, prev.tMean) },
    });
  }
  return out;
}

/** Profil de la parcelle avec la météo d'une campagne donnée à la place du climat moyen. */
export function withWeather(p: ParcelProfile, s: CampaignScenario): ParcelProfile {
  const sum = (a: number[]) => Math.round(a.reduce((x, y) => x + y, 0));
  const mean = s.monthly.tMean.reduce((a, b) => a + b, 0) / 12;
  return {
    ...p,
    climate: {
      ...p.climate,
      temperatures: { ...p.climate.temperatures, annual_mean_c: Math.round(mean * 10) / 10, monthly_mean_c: s.monthly.tMean },
      precipitation: { annual_mm: sum(s.monthly.rainMm), monthly_mm: s.monthly.rainMm },
      evapotranspiration: { ...p.climate.evapotranspiration, annual_etp_mm: sum(s.monthly.et0Mm), monthly_et0_mm: s.monthly.et0Mm },
    },
  };
}

/**
 * Repli quand la série annuelle n'est pas disponible (source climatique limitée) : scénarios
 * synthétiques tirés du climat moyen, la pluie étant modulée selon la variabilité interannuelle
 * mesurée (coefficient de variation de la pluie d'avril à septembre).
 */
export function syntheticYears(p: ParcelProfile, rainVariability: number, n = 10): YearWeather[] {
  const rain = p.climate.precipitation.monthly_mm;
  const et0 = p.climate.evapotranspiration.monthly_et0_mm;
  const t = p.climate.temperatures.monthly_mean_c;
  if (rain.length !== 12 || !et0 || et0.length !== 12 || t.length !== 12) return [];
  const cv = Math.min(0.5, Math.max(0.05, rainVariability || 0.2));
  // Quantiles réguliers d'une loi normale : années sèches à humides, symétriques
  const z = Array.from({ length: n }, (_, i) => {
    const q = (i + 0.5) / n;
    // Approximation de l'inverse de la loi normale (Tukey)
    return 4.91 * (q ** 0.14 - (1 - q) ** 0.14);
  });
  const base = new Date().getFullYear() - n;
  return z.map((zi, i) => {
    const r = Math.max(0.3, 1 + zi * cv);
    // Année sèche : un peu plus chaude et plus évaporante
    const e = 1 + Math.max(-0.08, Math.min(0.12, -zi * cv * 0.35));
    return {
      year: base + i,
      rainMm: rain.map((x) => Math.round(x * r * 10) / 10),
      et0Mm: et0.map((x) => Math.round(x * e * 10) / 10),
      tMean: t.map((x) => Math.round(((x ?? 10) + (e - 1) * 6) * 10) / 10),
    };
  });
}
