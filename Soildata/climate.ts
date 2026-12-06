import type { ClimateSummary } from "../src/lib/types";
import { fetchJson } from "./http";
import { dansEmpriseIgn } from "./relief";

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

/**
 * Open-Meteo Historical Weather API, sans paramètre `models` : modèle « Best Match », qui combine
 * ECMWF IFS HRES (9 km), ERA5 (0,25°) et ERA5-Land (0,1°). Sans paramètre `elevation`, Open-Meteo
 * ramène les variables à l'altitude d'un modèle numérique de terrain de 90 m par descente d'échelle
 * statistique (documentation https://open-meteo.com/en/docs/historical-weather-api) : pas le biais
 * d'altitude de NASA POWER. Si l'altitude de la parcelle est connue, elle est transmise telle quelle.
 */
export function urlOpenMeteo(lon: number, lat: number, altitudeM?: number | null): string {
  return (
    `https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    (estFini(altitudeM) ? `&elevation=${Math.round(altitudeM)}` : "") +
    `&start_date=${START_YEAR}-01-01&end_date=${END_YEAR}-12-31&timezone=Europe%2FParis` +
    `&daily=temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum,et0_fao_evapotranspiration,sunshine_duration,shortwave_radiation_sum,wind_speed_10m_mean,wind_gusts_10m_max,wind_direction_10m_dominant`
  );
}

async function fromOpenMeteo(lon: number, lat: number, altitudeM?: number | null): Promise<ClimateSummary> {
  const url = urlOpenMeteo(lon, lat, altitudeM);
  const d = await fetchJson<{ elevation?: number; daily: Record<string, (number | null)[]> & { time: string[] } }>(url, {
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
    `Open-Meteo Historical API (Best Match : ECMWF IFS, ERA5 / ERA5-Land, Copernicus), ${START_YEAR}–${END_YEAR}, ETP Penman-Monteith FAO-56` +
      (estFini(d.elevation) ? `, altitude de calcul ${Math.round(d.elevation)} m` : ""),
  );
  if (!resume) throw new Error("Open-Meteo (ERA5) : aucune année complète");
  // et0_fao_evapotranspiration : ET0 Penman-Monteith FAO-56 calculée par Open-Meteo (documentation Historical Weather API)
  return { ...resume, provider: "open-meteo-era5", et0Method: "Penman-Monteith FAO-56 (fournie par Open-Meteo)" };
}

/**
 * Rayonnement extraterrestre Ra (MJ/m²/j), FAO-56 (Allen et al., 1998) : éq. 21, avec dr éq. 23,
 * déclinaison éq. 24 et angle horaire au coucher éq. 25.
 */
export function rayonnementExtraterrestre(lat: number, doy: number): number {
  const phi = (lat * Math.PI) / 180;
  const dr = 1 + 0.033 * Math.cos((2 * Math.PI * doy) / 365);
  const delta = 0.409 * Math.sin((2 * Math.PI * doy) / 365 - 1.39);
  const ws = Math.acos(Math.max(-1, Math.min(1, -Math.tan(phi) * Math.tan(delta))));
  return ((24 * 60) / Math.PI) * 0.082 * dr * (ws * Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.sin(ws));
}

/**
 * ET0 Hargreaves-Samani (mm/j), dernier recours en repli NASA POWER, pour les jours sans rayonnement,
 * humidité ou vent. FAO-56 éq. 52 (0,0023 × (Tmoy + 17,8) × √(Tmax − Tmin) × Ra), Ra converti en mm/j
 * par 0,408 (éq. 20). FAO-56 (chap. 3, à propos de l'éq. 52) : tendance à sous-estimer par vent fort
 * (u2 > 3 m/s) et à surestimer par humidité relative élevée, d'où des déficits d'été trop forts en
 * climat océanique.
 */
export function hargreavesEt0(tmax: number, tmin: number, lat: number, doy: number): number {
  const ra = rayonnementExtraterrestre(lat, doy);
  const tmean = (tmax + tmin) / 2;
  return Math.max(0, 0.0023 * 0.408 * ra * (tmean + 17.8) * Math.sqrt(Math.max(0, tmax - tmin)));
}

/** Pression de vapeur saturante e°(T) en kPa, FAO-56 éq. 11. */
const pressionVapeurSaturante = (t: number) => 0.6108 * Math.exp((17.27 * t) / (t + 237.3));

/** Données d'un jour pour l'ET0 Penman-Monteith FAO-56. */
export interface JourPenmanMonteith {
  tmax: number; // °C
  tmin: number; // °C
  /** Pression de vapeur réelle ea (kPa) */
  ea: number;
  /** Rayonnement solaire global Rs (MJ/m²/j) */
  rs: number;
  /** Vent à 2 m u2 (m/s) */
  u2: number;
  /** Altitude (m) : pression atmosphérique (éq. 7) et rayonnement par ciel clair (éq. 37) */
  altitudeM: number;
  lat: number;
  /** Jour de l'année (1 à 366) */
  doy: number;
}

/**
 * ET0 de référence Penman-Monteith FAO-56 (mm/j), éq. 6, pas de temps journalier (G = 0, éq. 42).
 * Pente Δ éq. 13, pression éq. 7, constante psychrométrique éq. 8, es éq. 12 ; rayonnement net :
 * Rso éq. 37, Rns éq. 38 (albédo 0,23), Rnl éq. 39 (Rs/Rso plafonné à 1), Rn éq. 40.
 * Vérifiée sur l'exemple 18 de FAO-56 (Uccle, 6 juillet : 3,9 mm/j).
 */
export function penmanMonteithEt0(j: JourPenmanMonteith): number {
  const tmean = (j.tmax + j.tmin) / 2;
  const delta = (4098 * pressionVapeurSaturante(tmean)) / (tmean + 237.3) ** 2;
  const p = 101.3 * ((293 - 0.0065 * j.altitudeM) / 293) ** 5.26;
  const gamma = 0.665e-3 * p;
  const es = (pressionVapeurSaturante(j.tmax) + pressionVapeurSaturante(j.tmin)) / 2;
  // ea au-delà de es (humidité de la cellule appliquée à des températures corrigées) : air saturé
  const ea = Math.max(0, Math.min(j.ea, es));
  const rso = (0.75 + 2e-5 * j.altitudeM) * rayonnementExtraterrestre(j.lat, j.doy);
  const rns = (1 - 0.23) * j.rs;
  const rapport = rso > 0 ? Math.min(1, j.rs / rso) : 1;
  const sigma = 4.903e-9;
  const rnl =
    ((sigma * ((j.tmax + 273.16) ** 4 + (j.tmin + 273.16) ** 4)) / 2) * (0.34 - 0.14 * Math.sqrt(ea)) * (1.35 * rapport - 0.35);
  const rn = rns - rnl;
  const et0 = (0.408 * delta * rn + gamma * (900 / (tmean + 273)) * j.u2 * (es - ea)) / (delta + gamma * (1 + 0.34 * j.u2));
  return Math.max(0, et0);
}

/**
 * Pression de vapeur réelle ea (kPa) à partir de NASA POWER : point de rosée (FAO-56 éq. 14, méthode
 * préférée), sinon humidité relative moyenne (éq. 19, moins précise), sinon NaN.
 */
export function pressionVapeurReelle(tdew: number, rhMoyenne: number, tmax: number, tmin: number): number {
  if (estFini(tdew)) return pressionVapeurSaturante(tdew);
  if (estFini(rhMoyenne)) return ((pressionVapeurSaturante(tmax) + pressionVapeurSaturante(tmin)) / 2) * (rhMoyenne / 100);
  return Number.NaN;
}

/**
 * Gradient vertical de température de l'atmosphère type OACI / ISO 2533 : −6,5 °C par km, soit
 * −0,65 °C / 100 m. Ordre de grandeur cohérent avec les gradients annuels mesurés près du sol dans les
 * Alpes (−0,54 à −0,58 °C / 100 m, Rolland 2003, J. Climate 16:1032), plus faibles en hiver.
 */
export const GRADIENT_VERTICAL_C_PAR_M = -0.0065;

/** Correction de température (°C) pour passer de l'altitude moyenne de la cellule à celle de la parcelle. */
export function correctionAltitudeC(altitudeCelluleM: number, altitudeParcelleM: number): number {
  return (altitudeParcelleM - altitudeCelluleM) * GRADIENT_VERTICAL_C_PAR_M;
}

/** Tri lexicographique de clés textuelles (AAAAMMJJ), indépendant de la langue. */
function comparerCles(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** Réponse JSON du service quotidien de NASA POWER (point). */
export interface ReponseNasaPower {
  /** [longitude, latitude, altitude moyenne de la cellule MERRA-2 0,5° × 0,625° en m] */
  geometry?: { coordinates?: number[] };
  properties: { parameter: Record<string, Record<string, number>> };
}

/** Variables demandées : températures et pluie, plus rayonnement, point de rosée, humidité et vent pour Penman-Monteith. */
const PARAMETRES_NASA = "T2M_MAX,T2M_MIN,T2M,PRECTOTCORR,ALLSKY_SFC_SW_DWN,T2MDEW,RH2M,WS2M";

const formatC = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1).replace(".", ",")} °C`;

/**
 * Série journalière et libellés à partir d'une réponse NASA POWER (fonction pure, testée).
 * Températures corrigées du gradient vertical si l'altitude de la parcelle et celle de la cellule sont
 * connues. ET0 Penman-Monteith FAO-56 quand rayonnement, humidité et vent sont présents ; sinon, pour
 * le jour concerné, Hargreaves-Samani.
 */
export function serieNasaPower(
  d: ReponseNasaPower,
  lat: number,
  altitudeParcelleM?: number | null,
): { serie: DailySeries; source: string; et0Method: string } {
  const p = d.properties.parameter;
  const keys = Object.keys(p.T2M).sort(comparerCles); // clés AAAAMMJJ : ordre chronologique
  const val = (param: string, k: string) => {
    const v = p[param]?.[k];
    return estFini(v) && v !== -999 ? v : Number.NaN;
  };
  const altCellule = d.geometry?.coordinates?.[2];
  const cellule = estFini(altCellule) ? altCellule : null;
  const parcelle = estFini(altitudeParcelleM) ? altitudeParcelleM : null;
  const dt = cellule != null && parcelle != null ? correctionAltitudeC(cellule, parcelle) : 0;
  const altitudeCalcul = parcelle ?? cellule ?? 0;

  const dates = keys.map((k) => `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}`);
  const tmax = keys.map((k) => val("T2M_MAX", k) + dt);
  const tmin = keys.map((k) => val("T2M_MIN", k) + dt);
  let joursPm = 0;
  let joursHs = 0;
  const et0 = keys.map((k, i) => {
    const doy = doyOf(dates[i]);
    const ea = pressionVapeurReelle(val("T2MDEW", k), val("RH2M", k), val("T2M_MAX", k), val("T2M_MIN", k));
    const rs = val("ALLSKY_SFC_SW_DWN", k);
    const u2 = val("WS2M", k);
    if ([tmax[i], tmin[i], ea, rs, u2].every(Number.isFinite)) {
      joursPm++;
      return penmanMonteithEt0({ tmax: tmax[i], tmin: tmin[i], ea, rs, u2, altitudeM: altitudeCalcul, lat, doy });
    }
    joursHs++;
    return hargreavesEt0(tmax[i], tmin[i], lat, doy);
  });

  const methodePm = "Penman-Monteith FAO-56 (éq. 6, rayonnement net éq. 37-40), calculée par TERRA à partir de NASA POWER (rayonnement, point de rosée, vent à 2 m, températures)";
  const methodeHs = "Hargreaves-Samani (FAO-56 éq. 52), calculée par TERRA à partir des températures";
  let et0Method: string;
  let etpCourte: string;
  if (joursHs === 0) {
    et0Method = methodePm;
    etpCourte = "ETP Penman-Monteith FAO-56";
  } else if (joursPm === 0) {
    et0Method = `${methodeHs} (rayonnement, humidité ou vent absents de NASA POWER ; tend à surestimer en climat humide)`;
    etpCourte = "ETP Hargreaves-Samani (FAO-56 éq. 52)";
  } else {
    const part = Math.round((100 * joursHs) / (joursPm + joursHs));
    et0Method = `${methodePm} ; Hargreaves-Samani (FAO-56 éq. 52) sur ${part} % des jours, faute de rayonnement, d'humidité ou de vent`;
    etpCourte = `ETP Penman-Monteith FAO-56 (Hargreaves-Samani sur ${part} % des jours)`;
  }

  let altitude = "";
  if (cellule != null && parcelle != null) {
    altitude = `, températures corrigées de ${formatC(dt)} pour l'altitude (cellule ${Math.round(cellule)} m, parcelle ${Math.round(parcelle)} m, gradient −0,65 °C/100 m)`;
  } else if (cellule != null) {
    altitude = `, températures de la cellule (altitude moyenne ${Math.round(cellule)} m), non corrigées faute d'altitude de parcelle`;
  }

  return {
    serie: {
      dates,
      tmax,
      tmin,
      tmean: keys.map((k) => val("T2M", k) + dt),
      rain: keys.map((k) => Math.max(0, val("PRECTOTCORR", k) || 0)),
      et0,
      radiationMj: keys.map((k) => {
        const v = val("ALLSKY_SFC_SW_DWN", k);
        return Number.isFinite(v) ? v : null;
      }),
    },
    source: `NASA POWER (MERRA-2 0,5° × 0,625°, rayonnement CERES), ${START_YEAR}–${END_YEAR}, ${etpCourte}${altitude}`,
    et0Method,
  };
}

/**
 * Altitude du point (RGE ALTI de l'IGN), utilisée seulement en repli NASA POWER quand l'appelant ne
 * fournit pas l'altitude de la parcelle. Pas de repli Copernicus : il passe par Open-Meteo, dont le
 * quota est justement épuisé dans ce cas. Échec ou hors couverture : null (pas de correction).
 */
async function altitudeIgn(lon: number, lat: number): Promise<number | null> {
  if (!dansEmpriseIgn(lon, lat)) return null;
  const premiere = (r: { elevations?: unknown } | null | undefined) => (Array.isArray(r?.elevations) ? r.elevations[0] : undefined);
  try {
    const d = await fetchJson<{ elevations?: unknown }>(
      `https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json?lon=${lon.toFixed(6)}&lat=${lat.toFixed(6)}&resource=ign_rge_alti_wld&zonly=true`,
      {
        label: "Altimétrie IGN (RGE ALTI)",
        timeoutMs: 8000,
        retries: 0,
        ttlMs: 1000 * 60 * 60 * 24 * 365,
        valider: (r) => {
          const z = premiere(r);
          if (!(typeof z === "number" && Number.isFinite(z) && z > -1000)) throw new Error("altitude absente");
        },
      },
    );
    return premiere(d) as number;
  } catch {
    return null;
  }
}

async function fromNasaPower(lon: number, lat: number, altitudeM?: number | null): Promise<ClimateSummary> {
  const url =
    `https://power.larc.nasa.gov/api/temporal/daily/point?parameters=${PARAMETRES_NASA}&community=AG` +
    `&longitude=${lon.toFixed(4)}&latitude=${lat.toFixed(4)}&start=${START_YEAR}0101&end=${END_YEAR}1231&format=JSON`;
  const [d, altitude] = await Promise.all([
    fetchJson<ReponseNasaPower>(url, {
      label: "NASA POWER", timeoutMs: NASA_POWER_DELAI_MS, retries: 0, ttlMs: 1000 * 60 * 60 * 24 * 30,
      valider: (r) => {
        const q = r?.properties?.parameter;
        if (!q?.T2M || !q.T2M_MAX || !q.T2M_MIN || !q.PRECTOTCORR) throw new Error("réponse invalide");
      },
    }),
    estFini(altitudeM) ? Promise.resolve(altitudeM) : altitudeIgn(lon, lat),
  ]);
  const { serie, source, et0Method } = serieNasaPower(d, lat, altitude);
  const resume = summarizeClimate(serie, source);
  if (!resume) throw new Error("NASA POWER : aucune année complète");
  return { ...resume, provider: "nasa-power", et0Method };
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
// v2 : ETP Penman-Monteith et correction d'altitude en repli NASA POWER (les résumés v1 sont ignorés)
const CLIMAT_CACHE_PREFIXE = "terra:climat:v2:";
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

/**
 * Climat des 10 dernières années : cache local, sinon Open-Meteo, avec repli NASA POWER immédiat.
 * `altitudeM` (facultatif) : altitude de la parcelle, transmise à Open-Meteo et utilisée pour corriger
 * les températures NASA POWER ; à défaut, le repli NASA POWER interroge l'altitude IGN du point.
 */
export async function fetchClimate(lon: number, lat: number, altitudeM?: number | null): Promise<ClimateSummary> {
  const enCache = lireCacheClimat(lon, lat);
  if (enCache) return enCache;
  let resume: ClimateSummary | null = null;
  if (!openMeteoBloque()) {
    try {
      resume = await fromOpenMeteo(lon, lat, altitudeM);
    } catch (e) {
      if ((e as { status?: number }).status === 429) bloquerOpenMeteo();
      console.warn("Open-Meteo indisponible, repli NASA POWER", e);
    }
  }
  resume ??= await fromNasaPower(lon, lat, altitudeM);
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
