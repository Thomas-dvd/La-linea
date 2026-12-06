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

/** Valeur numérique exploitable (présente et finie). */
const estFini = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);
/** Arrondi au dixième. */
const arrondi1 = (v: number) => Math.round(v * 10) / 10;

/** Cumuls sur toutes les années complètes, alimentés jour par jour. */
interface Cumuls {
  rain: number; et0: number; tsum: number; tcount: number;
  frost: number; heat: number; heavy: number; sun: number; sunCount: number;
  gddW: number; gddS: number; deficit: number;
  minExt: number; maxExt: number;
  radSum: number; radCount: number;
  windSum: number; windCount: number; windMaxGust: number;
  sinDir: number; cosDir: number; dirCount: number;
  droughtEvents: number;
  monthly: { month: number; rainMm: number; et0Mm: number; tMean: number; c: number }[];
}

/** État propre à l'année en cours : pluie de saison, gels de printemps et d'automne, séquences sèches. */
interface AnneeEnCours { gr: number; lf: number | null; ff: number | null; curDry: number; maxDry: number }

function nouveauxCumuls(): Cumuls {
  return {
    rain: 0, et0: 0, tsum: 0, tcount: 0, frost: 0, heat: 0, heavy: 0, sun: 0, sunCount: 0,
    gddW: 0, gddS: 0, deficit: 0, minExt: Infinity, maxExt: -Infinity,
    radSum: 0, radCount: 0, windSum: 0, windCount: 0, windMaxGust: -Infinity,
    sinDir: 0, cosDir: 0, dirCount: 0, droughtEvents: 0,
    monthly: Array.from({ length: 12 }, (_, m) => ({ month: m + 1, rainMm: 0, et0Mm: 0, tMean: 0, c: 0 })),
  };
}

/** Températures du jour : moyenne annuelle et mensuelle, extrêmes absolus. */
function cumulerTemperatures(c: Cumuls, m: number, tm: number, tn: number, tx: number) {
  if (Number.isFinite(tm)) { c.tsum += tm; c.tcount++; c.monthly[m - 1].tMean += tm; c.monthly[m - 1].c++; }
  if (Number.isFinite(tn) && tn < c.minExt) c.minExt = tn;
  if (Number.isFinite(tx) && tx > c.maxExt) c.maxExt = tx;
}

/** Séquence sèche (pluie < 1 mm) : longueur courante, maximum de l'année, épisode compté au 14e jour. */
function cumulerSecheresse(c: Cumuls, a: AnneeEnCours, r: number) {
  if (r < 1.0) {
    a.curDry++;
    if (a.curDry > a.maxDry) a.maxDry = a.curDry;
    if (a.curDry === 14) c.droughtEvents++;
  } else {
    a.curDry = 0;
  }
}

/** Jour de gel : dernier gel de printemps (avant le 182e jour), premier gel d'automne ensuite. */
function cumulerGel(c: Cumuls, a: AnneeEnCours, tn: number, doy: number) {
  if (!(Number.isFinite(tn) && tn < 0)) return;
  c.frost++;
  if (doy < 182) a.lf = doy;
  else if (a.ff == null) a.ff = doy;
}

/** Indices saisonniers : chaleur estivale, fortes pluies, pluie de saison, déficit d'été, degrés-jours. */
function cumulerIndicesSaisonniers(c: Cumuls, a: AnneeEnCours, m: number, r: number, e: number, tm: number, tx: number) {
  if (Number.isFinite(tx) && tx > 32 && m >= 5 && m <= 7) c.heat++;
  if (r > 30) c.heavy++;
  if (m >= 4 && m <= 9) a.gr += r;
  if (m >= 6 && m <= 8) c.deficit += e - r;
  if (Number.isFinite(tm) && (m >= 10 || m <= 7)) c.gddW += Math.max(0, tm);
  if (Number.isFinite(tm) && m >= 4 && m <= 9) c.gddS += Math.max(0, tm - 6);
}

/** Séries facultatives : ensoleillement, rayonnement, vent moyen, rafale maximale et direction (moyenne vectorielle). */
function cumulerSeriesOptionnelles(c: Cumuls, s: DailySeries, i: number) {
  const ss = s.sunshineS?.[i];
  if (estFini(ss)) { c.sun += ss / 3600; c.sunCount++; }
  const rad = s.radiationMj?.[i];
  if (estFini(rad)) { c.radSum += rad; c.radCount++; }
  const ws = s.windSpeedKmh?.[i];
  if (estFini(ws)) { c.windSum += ws; c.windCount++; }
  const wg = s.windGustKmh?.[i];
  if (estFini(wg) && wg > c.windMaxGust) c.windMaxGust = wg;
  const wd = s.windDirDeg?.[i];
  if (estFini(wd)) {
    const radDeg = (wd * Math.PI) / 180;
    c.sinDir += Math.sin(radDeg);
    c.cosDir += Math.cos(radDeg);
    c.dirCount++;
  }
}

/** Intègre un jour de la série dans les cumuls globaux et ceux de l'année en cours. */
function cumulerJour(c: Cumuls, a: AnneeEnCours, s: DailySeries, i: number) {
  const d = s.dates[i];
  const m = +d.slice(5, 7);
  const r = Number.isFinite(s.rain[i]) ? s.rain[i] : 0;
  const e = Number.isFinite(s.et0[i]) ? s.et0[i] : 0;
  const tm = s.tmean[i], tn = s.tmin[i], tx = s.tmax[i];
  c.rain += r; c.et0 += e;
  cumulerTemperatures(c, m, tm, tn, tx);
  c.monthly[m - 1].rainMm += r; c.monthly[m - 1].et0Mm += e;
  cumulerSecheresse(c, a, r);
  cumulerGel(c, a, tn, doyOf(d));
  cumulerIndicesSaisonniers(c, a, m, r, e, tm, tx);
  cumulerSeriesOptionnelles(c, s, i);
}

/** Moyenne d'une série facultative, seulement si elle couvre plus de 300 jours par an en moyenne. */
const moyenneSiCouverte = (somme: number, nb: number, n: number) => (nb > 300 * n ? arrondi1(somme / nb) : null);
/** Arrondi au dixième d'un extrême, null s'il n'a jamais été observé. */
const extremeOuNull = (v: number) => (Number.isFinite(v) ? arrondi1(v) : null);

/** Indicateurs dérivés des valeurs annuelles : variabilité de la pluie de saison, sécheresse, vent dominant. */
function indicateursAnnuels(c: Cumuls, maxDryByYear: number[], growingRainByYear: number[]) {
  const meanGr = growingRainByYear.reduce((a, b) => a + b, 0) / (growingRainByYear.length || 1);
  const sdGr = Math.sqrt(growingRainByYear.reduce((a, b) => a + (b - meanGr) ** 2, 0) / (growingRainByYear.length || 1));
  const meanMaxDry = maxDryByYear.length ? maxDryByYear.reduce((a, b) => a + b, 0) / maxDryByYear.length : null;
  const dominantDir = c.dirCount > 0 ? Math.round(((Math.atan2(c.sinDir, c.cosDir) * 180) / Math.PI + 360) % 360) : null;
  return {
    meanGr,
    rainVariability: meanGr ? sdGr / meanGr : 0,
    maxConsecutiveDryDays: meanMaxDry != null ? Math.round(meanMaxDry) : null,
    dominantDir,
  };
}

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
  const c = nouveauxCumuls();
  const maxDryByYear: number[] = [];
  const growingRainByYear: number[] = [];
  const lastFrost: number[] = [];
  const firstFrost: number[] = [];

  for (const [, idx] of fullYears) {
    const a: AnneeEnCours = { gr: 0, lf: null, ff: null, curDry: 0, maxDry: 0 };
    for (const i of idx) cumulerJour(c, a, s, i);
    maxDryByYear.push(a.maxDry);
    growingRainByYear.push(a.gr);
    if (a.lf != null) lastFrost.push(a.lf);
    if (a.ff != null) firstFrost.push(a.ff);
  }
  const annuels = indicateursAnnuels(c, maxDryByYear, growingRainByYear);
  const yrs = fullYears.map(([y]) => y);
  return {
    years: fullYears.length,
    periodLabel: `${Math.min(...yrs)}–${Math.max(...yrs)}`,
    annualRainMm: c.rain / n,
    growingRainMm: annuels.meanGr,
    annualEt0Mm: c.et0 / n,
    summerDeficitMm: Math.max(0, c.deficit / n),
    meanTempC: c.tcount ? c.tsum / c.tcount : Number.NaN,
    gddWinterCrops: c.gddW / n,
    gddSummerCrops: c.gddS / n,
    frostDaysPerYear: c.frost / n,
    lastSpringFrostDoy: median(lastFrost),
    firstAutumnFrostDoy: median(firstFrost),
    heatDaysPerYear: c.heat / n,
    heavyRainDaysPerYear: c.heavy / n,
    sunshineHoursPerYear: c.sunCount > 300 * n ? c.sun / n : null,
    rainVariability: annuels.rainVariability,
    minExtremeC: extremeOuNull(c.minExt),
    maxExtremeC: extremeOuNull(c.maxExt),
    droughtEventsPerYear: arrondi1(c.droughtEvents / n),
    maxConsecutiveDryDays: annuels.maxConsecutiveDryDays,
    solarRadiationMjM2Day: moyenneSiCouverte(c.radSum, c.radCount, n),
    windMeanSpeedKmh: moyenneSiCouverte(c.windSum, c.windCount, n),
    windMaxGustKmh: extremeOuNull(c.windMaxGust),
    windDominantDirDeg: annuels.dominantDir,
    monthly: c.monthly.map((m) => ({ month: m.month, rainMm: m.rainMm / n, et0Mm: m.et0Mm / n, tMean: m.c ? m.tMean / m.c : Number.NaN })),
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
    `Open-Meteo Historical API (réanalyse ERA5 / ERA5-Land, Copernicus), ${START_YEAR}–${END_YEAR}, ETP Penman-Monteith FAO-56`,
  );
  if (!resume) throw new Error("Open-Meteo (ERA5) : aucune année complète");
  // et0_fao_evapotranspiration : ET0 Penman-Monteith FAO-56 calculée par Open-Meteo (documentation Historical Weather API)
  return { ...resume, provider: "open-meteo-era5", et0Method: "Penman-Monteith FAO-56 (fournie par Open-Meteo)" };
}

/**
 * ET0 Hargreaves-Samani (mm/j), utilisée seulement en repli NASA POWER (pas de vent ni d'humidité demandés).
 * FAO-56 (Allen et al., 1998) : éq. 52 (0,0023 × (Tmoy + 17,8) × √(Tmax − Tmin) × Ra), Ra éq. 21 en MJ/m²/j
 * converti en mm/j par 0,408 (éq. 20), dr éq. 23, déclinaison éq. 24, angle horaire au coucher éq. 25.
 */
export function hargreavesEt0(tmax: number, tmin: number, lat: number, doy: number): number {
  const phi = (lat * Math.PI) / 180;
  const dr = 1 + 0.033 * Math.cos((2 * Math.PI * doy) / 365);
  const delta = 0.409 * Math.sin((2 * Math.PI * doy) / 365 - 1.39);
  const ws = Math.acos(Math.max(-1, Math.min(1, -Math.tan(phi) * Math.tan(delta))));
  const ra = ((24 * 60) / Math.PI) * 0.082 * dr * (ws * Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.sin(ws));
  const tmean = (tmax + tmin) / 2;
  return Math.max(0, 0.0023 * 0.408 * ra * (tmean + 17.8) * Math.sqrt(Math.max(0, tmax - tmin)));
}

/** Tri lexicographique de clés textuelles (AAAAMMJJ), indépendant de la langue. */
function comparerCles(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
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
  const keys = Object.keys(p.T2M).sort(comparerCles); // clés AAAAMMJJ : ordre chronologique
  const clean = (v: number) => (v === -999 ? Number.NaN : v);
  const dates = keys.map((k) => `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}`);
  const tmax = keys.map((k) => clean(p.T2M_MAX[k]));
  const tmin = keys.map((k) => clean(p.T2M_MIN[k]));
  const resume = summarizeClimate(
    { dates, tmax, tmin, tmean: keys.map((k) => clean(p.T2M[k])), rain: keys.map((k) => Math.max(0, clean(p.PRECTOTCORR[k]) || 0)),
      et0: dates.map((dt, i) => hargreavesEt0(tmax[i], tmin[i], lat, doyOf(dt))) },
    `NASA POWER (MERRA-2), ${START_YEAR}–${END_YEAR}, ETP Hargreaves-Samani (FAO-56 éq. 52)`,
  );
  if (!resume) throw new Error("NASA POWER : aucune année complète");
  return { ...resume, provider: "nasa-power", et0Method: "Hargreaves-Samani (FAO-56 éq. 52), calculée par TERRA à partir des températures" };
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

/**
 * Cache local du résumé climatique, par coordonnées arrondies à 0,01° (environ 1 km, plus fin que la maille
 * ERA5-Land de 0,1° indiquée par Open-Meteo) : une même parcelle garde les mêmes chiffres d'une session à
 * l'autre, même si Open-Meteo répond 429 un jour et pas le lendemain. L'entrée est datée ; elle est
 * ignorée si la période de référence a changé ou au bout de `CLIMAT_CACHE_TTL_MS`.
 */
const CLIMAT_CACHE_PREFIXE = "terra:climat:v1:";
export const CLIMAT_CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 30;

interface EntreeCacheClimat { date: string; periode: string; resume: ClimateSummary }

function stockageLocal(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function cleCacheClimat(lon: number, lat: number): string {
  return `${CLIMAT_CACHE_PREFIXE}${lat.toFixed(2)},${lon.toFixed(2)}`;
}

/** Résumé mis en cache pour ces coordonnées, s'il est encore valable (même période, moins de 30 jours). */
export function lireCacheClimat(lon: number, lat: number, maintenant = Date.now()): ClimateSummary | null {
  try {
    const brut = stockageLocal()?.getItem(cleCacheClimat(lon, lat));
    if (!brut) return null;
    const e = JSON.parse(brut) as EntreeCacheClimat;
    if (e.periode !== `${START_YEAR}–${END_YEAR}`) return null;
    const age = maintenant - Date.parse(e.date);
    // Une date dans le futur (horloge reculée) invalide aussi l'entrée
    if (!(age >= 0 && age < CLIMAT_CACHE_TTL_MS)) return null;
    return e.resume?.monthly?.length === 12 ? e.resume : null;
  } catch {
    return null;
  }
}

function ecrireCacheClimat(lon: number, lat: number, resume: ClimateSummary): void {
  try {
    const e: EntreeCacheClimat = { date: new Date().toISOString(), periode: `${START_YEAR}–${END_YEAR}`, resume };
    stockageLocal()?.setItem(cleCacheClimat(lon, lat), JSON.stringify(e));
  } catch {
    /* quota plein ou stockage indisponible : pas de cache */
  }
}

/** Climat des 10 dernières années : cache local, sinon Open-Meteo, avec repli NASA POWER immédiat. */
export async function fetchClimate(lon: number, lat: number): Promise<ClimateSummary> {
  const enCache = lireCacheClimat(lon, lat);
  if (enCache) return enCache;
  let resume: ClimateSummary | null = null;
  if (!openMeteoBloque()) {
    try {
      resume = await fromOpenMeteo(lon, lat);
    } catch (e) {
      if ((e as { status?: number }).status === 429) bloquerOpenMeteo();
      console.warn("Open-Meteo indisponible, repli NASA POWER", e);
    }
  }
  resume ??= await fromNasaPower(lon, lat);
  ecrireCacheClimat(lon, lat, resume);
  return resume;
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
