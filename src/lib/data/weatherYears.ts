import { fetchJson, HttpError } from "../../../Soildata/http";
import { hargreavesEt0 } from "../../../Soildata/climate";
import { centroidOf } from "../geo";
import type { ParcelGeometry } from "../types";
import { yearsFromDaily, type YearWeather } from "../engine/projet/weather";

/**
 * Météo réelle des 10 dernières années, année par année, pour la projection pluriannuelle.
 * Même requête (et donc même cache) que le diagnostic climatique de `Soildata/climate.ts` :
 * aucune requête supplémentaire quand la parcelle a déjà été diagnostiquée. Le diagnostic n'en
 * garde que les moyennes ; ici on conserve chaque année.
 */
const END_YEAR = new Date().getFullYear() - 1;
const START_YEAR = END_YEAR - 9;
const OM_BASE = "temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum,et0_fao_evapotranspiration,sunshine_duration";
const OM_EXTRA = "shortwave_radiation_sum,wind_speed_10m_mean,wind_gusts_10m_max,wind_direction_10m_dominant";

export interface WeatherYears {
  years: YearWeather[];
  source: string;
}

async function fromOpenMeteo(lon: number, lat: number): Promise<WeatherYears> {
  const url = (daily: string) =>
    `https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&start_date=${START_YEAR}-01-01&end_date=${END_YEAR}-12-31&timezone=Europe%2FParis&daily=${daily}`;
  type Daily = { daily: Record<string, (number | null)[]> & { time: string[] } };
  const get = (daily: string) => fetchJson<Daily>(url(daily), { label: "Open-Meteo (ERA5)", timeoutMs: 45000, ttlMs: 1000 * 60 * 60 * 24 * 30 });
  let d: Daily;
  try {
    d = await get(`${OM_BASE},${OM_EXTRA}`);
  } catch (e) {
    if (!(e instanceof HttpError && e.status === 400)) throw e;
    d = await get(OM_BASE);
  }
  const n = (k: string) => (d.daily[k] ?? []).map((v) => (v == null ? NaN : v));
  return {
    years: yearsFromDaily(d.daily.time, n("temperature_2m_mean"), n("precipitation_sum"), n("et0_fao_evapotranspiration")),
    source: `Open-Meteo (réanalyse ERA5), météo réelle ${START_YEAR}–${END_YEAR}`,
  };
}

async function fromNasaPower(lon: number, lat: number): Promise<WeatherYears> {
  const url =
    `https://power.larc.nasa.gov/api/temporal/daily/point?parameters=T2M_MAX,T2M_MIN,T2M,PRECTOTCORR&community=AG` +
    `&longitude=${lon.toFixed(4)}&latitude=${lat.toFixed(4)}&start=${START_YEAR}0101&end=${END_YEAR}1231&format=JSON`;
  const d = await fetchJson<{ properties: { parameter: Record<string, Record<string, number>> } }>(url, {
    label: "NASA POWER", timeoutMs: 60000, ttlMs: 1000 * 60 * 60 * 24 * 30,
  });
  const p = d.properties.parameter;
  const keys = Object.keys(p.T2M).sort();
  const clean = (v: number) => (v === -999 ? NaN : v);
  const dates = keys.map((k) => `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}`);
  const doy = (s: string) => Math.floor((Date.parse(s + "T00:00:00Z") - Date.UTC(+s.slice(0, 4), 0, 0)) / 86400000);
  const et0 = dates.map((dt, i) => hargreavesEt0(clean(p.T2M_MAX[keys[i]]), clean(p.T2M_MIN[keys[i]]), lat, doy(dt)));
  return {
    years: yearsFromDaily(dates, keys.map((k) => clean(p.T2M[k])), keys.map((k) => Math.max(0, clean(p.PRECTOTCORR[k]) || 0)), et0),
    source: `NASA POWER, météo réelle ${START_YEAR}–${END_YEAR} (ET0 Hargreaves)`,
  };
}

/** Météo année par année : Open-Meteo, puis NASA POWER. Renvoie `null` si aucune source ne répond. */
export async function fetchWeatherYears(geometry: ParcelGeometry): Promise<WeatherYears | null> {
  const [lon, lat] = centroidOf(geometry);
  for (const f of [fromOpenMeteo, fromNasaPower]) {
    try {
      const r = await f(lon, lat);
      if (r.years.length >= 3) return r;
    } catch (e) {
      console.warn("Météo annuelle indisponible", e);
    }
  }
  return null;
}
