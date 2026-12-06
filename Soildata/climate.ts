import type { ClimateSummary } from "../src/lib/types";
import { fetchJson } from "./http";

export interface DailySeries {
  dates: string[]; // YYYY-MM-DD
  tmax: number[];
  tmin: number[];
  tmean: number[];
  rain: number[];
  et0: number[];
  sunshineS?: (number | null)[];
  radiationMj?: (number | null)[];
  windSpeedKmh?: (number | null)[];
  windGustKmh?: (number | null)[];
  windDirDeg?: (number | null)[];
}

const END_YEAR = new Date().getFullYear() - 1;
/**
 * Délais d'expiration par requête. Pas de nouvelle tentative : Open-Meteo a NASA POWER en repli,
 * et NASA POWER a les données de secours du profil. Pire cas du climat : environ 35 s.
 */
const OPEN_METEO_DELAI_MS = 15000;
const NASA_POWER_DELAI_MS = 20000;
/** Budget total du climat (les deux sources en série), utilisé par le profil de parcelle. */
export const CLIMAT_DELAI_MS = OPEN_METEO_DELAI_MS + NASA_POWER_DELAI_MS + 1000;
const START_YEAR = END_YEAR - 9; // 10 campagnes complètes

const doyOf = (d: string) => {
  const dt = new Date(d + "T00:00:00Z");
  return Math.floor((dt.getTime() - Date.UTC(dt.getUTCFullYear(), 0, 0)) / 86400000);
};
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Agrège une série journalière en indicateurs agroclimatiques (fonction pure, testée).
 * Renvoie null s'il n'y a aucune année complète (au moins 360 jours) : des moyennes calculées sur rien
 * vaudraient 0 et passeraient pour un climat réel sans pluie ni gel.
 */
export function summarizeClimate(s: DailySeries, source: string): ClimateSummary | null {
  const years = new Map<number, number[]>();
  s.dates.forEach((d, i) => {
    const y = +d.slice(0, 4);
    if (!years.has(y)) years.set(y, []);
    years.get(y)!.push(i);
  });
  const fullYears = [...years.entries()].filter(([, idx]) => idx.length >= 360);
  if (!fullYears.length) return null;
  const n = fullYears.length;
  let rain = 0, et0 = 0, tsum = 0, tcount = 0, frost = 0, heat = 0, heavy = 0, sun = 0, sunCount = 0;
  let gddW = 0, gddS = 0, deficit = 0;
  let minExt = Infinity, maxExt = -Infinity;
  let radSum = 0, radCount = 0;
  let windSum = 0, windCount = 0, windMaxGust = -Infinity;
  let sinDir = 0, cosDir = 0, dirCount = 0;
  let droughtEvents = 0;
  const maxDryByYear: number[] = [];
  const growingRainByYear: number[] = [];
  const lastFrost: number[] = [];
  const firstFrost: number[] = [];
  const monthly = Array.from({ length: 12 }, (_, m) => ({ month: m + 1, rainMm: 0, et0Mm: 0, tMean: 0, c: 0 }));

  for (const [, idx] of fullYears) {
    let gr = 0, lf: number | null = null, ff: number | null = null;
    let curDry = 0, maxDry = 0;
    for (const i of idx) {
      const d = s.dates[i];
      const m = +d.slice(5, 7);
      const doy = doyOf(d);
      const r = Number.isFinite(s.rain[i]) ? s.rain[i] : 0;
      const e = Number.isFinite(s.et0[i]) ? s.et0[i] : 0;
      const tm = s.tmean[i], tn = s.tmin[i], tx = s.tmax[i];
      rain += r; et0 += e;
      if (Number.isFinite(tm)) { tsum += tm; tcount++; monthly[m - 1].tMean += tm; monthly[m - 1].c++; }
      if (Number.isFinite(tn) && tn < minExt) minExt = tn;
      if (Number.isFinite(tx) && tx > maxExt) maxExt = tx;
      monthly[m - 1].rainMm += r; monthly[m - 1].et0Mm += e;
      if (r < 1.0) {
        curDry++;
        if (curDry > maxDry) maxDry = curDry;
        if (curDry === 14) droughtEvents++;
      } else {
        curDry = 0;
      }
      if (Number.isFinite(tn) && tn < 0) {
        frost++;
        if (doy < 182) lf = doy;
        else if (ff == null) ff = doy;
      }
      if (Number.isFinite(tx) && tx > 32 && m >= 5 && m <= 7) heat++;
      if (r > 30) heavy++;
      if (m >= 4 && m <= 9) gr += r;
      if (m >= 6 && m <= 8) deficit += e - r;
      if (Number.isFinite(tm) && (m >= 10 || m <= 7)) gddW += Math.max(0, tm);
      if (Number.isFinite(tm) && m >= 4 && m <= 9) gddS += Math.max(0, tm - 6);
      const ss = s.sunshineS?.[i];
      if (ss != null && Number.isFinite(ss)) { sun += ss / 3600; sunCount++; }
      const rad = s.radiationMj?.[i];
      if (rad != null && Number.isFinite(rad)) { radSum += rad; radCount++; }
      const ws = s.windSpeedKmh?.[i];
      if (ws != null && Number.isFinite(ws)) { windSum += ws; windCount++; }
      const wg = s.windGustKmh?.[i];
      if (wg != null && Number.isFinite(wg) && wg > windMaxGust) windMaxGust = wg;
      const wd = s.windDirDeg?.[i];
      if (wd != null && Number.isFinite(wd)) {
        const radDeg = (wd * Math.PI) / 180;
        sinDir += Math.sin(radDeg);
        cosDir += Math.cos(radDeg);
        dirCount++;
      }
    }
    maxDryByYear.push(maxDry);
    growingRainByYear.push(gr);
    if (lf != null) lastFrost.push(lf);
    if (ff != null) firstFrost.push(ff);
  }
  const meanGr = growingRainByYear.reduce((a, b) => a + b, 0) / (growingRainByYear.length || 1);
  const sdGr = Math.sqrt(growingRainByYear.reduce((a, b) => a + (b - meanGr) ** 2, 0) / (growingRainByYear.length || 1));
  const meanMaxDry = maxDryByYear.length ? maxDryByYear.reduce((a, b) => a + b, 0) / maxDryByYear.length : null;
  const dominantDir = dirCount > 0 ? Math.round(((Math.atan2(sinDir, cosDir) * 180) / Math.PI + 360) % 360) : null;
  const yrs = fullYears.map(([y]) => y);
  return {
    years: fullYears.length,
    periodLabel: `${Math.min(...yrs)}–${Math.max(...yrs)}`,
    annualRainMm: rain / n,
    growingRainMm: meanGr,
    annualEt0Mm: et0 / n,
    summerDeficitMm: Math.max(0, deficit / n),
    meanTempC: tcount ? tsum / tcount : Number.NaN,
    gddWinterCrops: gddW / n,
    gddSummerCrops: gddS / n,
    frostDaysPerYear: frost / n,
    lastSpringFrostDoy: median(lastFrost),
    firstAutumnFrostDoy: median(firstFrost),
    heatDaysPerYear: heat / n,
    heavyRainDaysPerYear: heavy / n,
    sunshineHoursPerYear: sunCount > 300 * n ? sun / n : null,
    rainVariability: meanGr ? sdGr / meanGr : 0,
    minExtremeC: Number.isFinite(minExt) ? Math.round(minExt * 10) / 10 : null,
    maxExtremeC: Number.isFinite(maxExt) ? Math.round(maxExt * 10) / 10 : null,
    droughtEventsPerYear: Math.round((droughtEvents / n) * 10) / 10,
    maxConsecutiveDryDays: meanMaxDry != null ? Math.round(meanMaxDry) : null,
    solarRadiationMjM2Day: radCount > 300 * n ? Math.round((radSum / radCount) * 10) / 10 : null,
    windMeanSpeedKmh: windCount > 300 * n ? Math.round((windSum / windCount) * 10) / 10 : null,
    windMaxGustKmh: Number.isFinite(windMaxGust) ? Math.round(windMaxGust * 10) / 10 : null,
    windDominantDirDeg: dominantDir,
    monthly: monthly.map((m) => ({ month: m.month, rainMm: m.rainMm / n, et0Mm: m.et0Mm / n, tMean: m.c ? m.tMean / m.c : Number.NaN })),
    source,
  };
}

async function fromOpenMeteo(lon: number, lat: number): Promise<ClimateSummary> {
  const url =
    `https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&start_date=${START_YEAR}-01-01&end_date=${END_YEAR}-12-31&timezone=Europe%2FParis` +
    `&daily=temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum,et0_fao_evapotranspiration,sunshine_duration,shortwave_radiation_sum,wind_speed_10m_mean,wind_gusts_10m_max,wind_direction_10m_dominant`;
  const d = await fetchJson<{ daily: Record<string, (number | null)[]> & { time: string[] } }>(url, {
    label: "Open-Meteo (ERA5)", timeoutMs: OPEN_METEO_DELAI_MS, retries: 0, ttlMs: 1000 * 60 * 60 * 24 * 30,
    valider: (r) => {
      if (!Array.isArray(r?.daily?.time)) throw new Error("réponse invalide");
    },
  });
  const n = (k: string) => (d.daily[k] ?? []).map((v) => (v == null ? Number.NaN : v));
  const resume = summarizeClimate(
    {
      dates: d.daily.time,
      tmax: n("temperature_2m_max"),
      tmin: n("temperature_2m_min"),
      tmean: n("temperature_2m_mean"),
      rain: n("precipitation_sum"),
      et0: n("et0_fao_evapotranspiration"),
      sunshineS: d.daily.sunshine_duration,
      radiationMj: d.daily.shortwave_radiation_sum,
      windSpeedKmh: d.daily.wind_speed_10m_mean,
      windGustKmh: d.daily.wind_gusts_10m_max,
      windDirDeg: d.daily.wind_direction_10m_dominant,
    },
    `Open-Meteo Historical API (réanalyse ERA5 / ERA5-Land, Copernicus), ${START_YEAR}–${END_YEAR}`,
  );
  if (!resume) throw new Error("Open-Meteo (ERA5) : aucune année complète");
  return resume;
}

/** ET0 Hargreaves-Samani (mm/j) — utilisée seulement en repli NASA POWER. */
export function hargreavesEt0(tmax: number, tmin: number, lat: number, doy: number): number {
  const phi = (lat * Math.PI) / 180;
  const dr = 1 + 0.033 * Math.cos((2 * Math.PI * doy) / 365);
  const delta = 0.409 * Math.sin((2 * Math.PI * doy) / 365 - 1.39);
  const ws = Math.acos(Math.max(-1, Math.min(1, -Math.tan(phi) * Math.tan(delta))));
  const ra = ((24 * 60) / Math.PI) * 0.082 * dr * (ws * Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.sin(ws));
  const tmean = (tmax + tmin) / 2;
  return Math.max(0, 0.0023 * 0.408 * ra * (tmean + 17.8) * Math.sqrt(Math.max(0, tmax - tmin)));
}

async function fromNasaPower(lon: number, lat: number): Promise<ClimateSummary> {
  const url =
    `https://power.larc.nasa.gov/api/temporal/daily/point?parameters=T2M_MAX,T2M_MIN,T2M,PRECTOTCORR&community=AG` +
    `&longitude=${lon.toFixed(4)}&latitude=${lat.toFixed(4)}&start=${START_YEAR}0101&end=${END_YEAR}1231&format=JSON`;
  const d = await fetchJson<{ properties: { parameter: Record<string, Record<string, number>> } }>(url, {
    label: "NASA POWER", timeoutMs: NASA_POWER_DELAI_MS, retries: 0, ttlMs: 1000 * 60 * 60 * 24 * 30,
    valider: (r) => {
      const q = r?.properties?.parameter;
      if (!q?.T2M || !q.T2M_MAX || !q.T2M_MIN || !q.PRECTOTCORR) throw new Error("réponse invalide");
    },
  });
  const p = d.properties.parameter;
  const keys = Object.keys(p.T2M).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)); // clés AAAAMMJJ : ordre chronologique
  const clean = (v: number) => (v === -999 ? Number.NaN : v);
  const dates = keys.map((k) => `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}`);
  const tmax = keys.map((k) => clean(p.T2M_MAX[k]));
  const tmin = keys.map((k) => clean(p.T2M_MIN[k]));
  const resume = summarizeClimate(
    { dates, tmax, tmin, tmean: keys.map((k) => clean(p.T2M[k])), rain: keys.map((k) => Math.max(0, clean(p.PRECTOTCORR[k]) || 0)),
      et0: dates.map((dt, i) => hargreavesEt0(tmax[i], tmin[i], lat, doyOf(dt))) },
    `NASA POWER (MERRA-2), ${START_YEAR}–${END_YEAR}, ET0 Hargreaves`,
  );
  if (!resume) throw new Error("NASA POWER : aucune année complète");
  return resume;
}

/**
 * Quota gratuit Open-Meteo atteint (429) : on passe directement par NASA POWER pendant 1 h.
 * L'échéance est gardée en sessionStorage pour survivre à un rechargement de la page.
 */
const CLE_BLOCAGE = "terra:openmeteo:bloque-jusqua";
let openMeteoBlockedUntil = 0;
function openMeteoBloque(): boolean {
  try {
    openMeteoBlockedUntil = Math.max(openMeteoBlockedUntil, Number(sessionStorage.getItem(CLE_BLOCAGE)) || 0);
  } catch {
    /* sessionStorage indisponible (hors navigateur) : mémoire seulement */
  }
  return Date.now() < openMeteoBlockedUntil;
}
function bloquerOpenMeteo() {
  openMeteoBlockedUntil = Date.now() + 3600_000;
  try {
    sessionStorage.setItem(CLE_BLOCAGE, String(openMeteoBlockedUntil));
  } catch {
    /* sessionStorage indisponible : mémoire seulement */
  }
}
/** Lève le blocage Open-Meteo (tests). */
export function reinitialiserBlocageOpenMeteo() {
  openMeteoBlockedUntil = 0;
  try {
    sessionStorage.removeItem(CLE_BLOCAGE);
  } catch {
    /* rien à faire */
  }
}

/** Climat des 10 dernières années : Open-Meteo, avec repli NASA POWER immédiat (aucune relance d'Open-Meteo). */
export async function fetchClimate(lon: number, lat: number): Promise<ClimateSummary> {
  if (!openMeteoBloque()) {
    try {
      return await fromOpenMeteo(lon, lat);
    } catch (e) {
      if ((e as { status?: number }).status === 429) bloquerOpenMeteo();
      console.warn("Open-Meteo indisponible, repli NASA POWER", e);
    }
  }
  return fromNasaPower(lon, lat);
}

export interface ForecastDay { date: string; tmin: number; tmax: number; rain: number; et0: number; frost: boolean }

/** Prévisions 7 jours (gel, pluie, ETP) — Open-Meteo Forecast. */
export async function fetchForecast(lon: number, lat: number): Promise<ForecastDay[]> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&timezone=Europe%2FParis` +
    `&daily=temperature_2m_min,temperature_2m_max,precipitation_sum,et0_fao_evapotranspiration&forecast_days=7`;
  const d = await fetchJson<{ daily: { time: string[]; temperature_2m_min: number[]; temperature_2m_max: number[]; precipitation_sum: number[]; et0_fao_evapotranspiration: number[] } }>(
    url, { label: "Prévisions Open-Meteo", ttlMs: 1000 * 60 * 60 * 3 },
  );
  return d.daily.time.map((date, i) => ({
    date, tmin: d.daily.temperature_2m_min[i], tmax: d.daily.temperature_2m_max[i],
    rain: d.daily.precipitation_sum[i], et0: d.daily.et0_fao_evapotranspiration[i], frost: d.daily.temperature_2m_min[i] < 0,
  }));
}
