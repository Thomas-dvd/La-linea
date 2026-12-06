import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  correctionAltitudeC,
  fetchClimate,
  hargreavesEt0,
  penmanMonteithEt0,
  pressionVapeurReelle,
  reinitialiserBlocageOpenMeteo,
  serieNasaPower,
  urlOpenMeteo,
  type ReponseNasaPower,
} from "./climate";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function stockageMemoire() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

beforeEach(() => {
  reinitialiserBlocageOpenMeteo();
  vi.stubGlobal("localStorage", stockageMemoire());
  vi.stubGlobal("sessionStorage", stockageMemoire());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * Réponse NASA POWER figée (extrait réel du service quotidien, 1er au 3 juillet 2024, 45,6° N 2,9° E,
 * communauté AG) : la 3e coordonnée est l'altitude moyenne de la cellule MERRA-2 (817,7 m).
 */
const NASA_AUVERGNE_JUILLET_2024: ReponseNasaPower = {
  geometry: { coordinates: [2.9, 45.6, 817.7] },
  properties: {
    parameter: {
      T2M_MAX: { "20240701": 19.65, "20240702": 15.39, "20240703": 17.06 },
      T2M_MIN: { "20240701": 11.88, "20240702": 10.2, "20240703": 10.73 },
      T2M: { "20240701": 15.49, "20240702": 12.83, "20240703": 13.65 },
      PRECTOTCORR: { "20240701": 0.8, "20240702": 0.36, "20240703": 0.61 },
      ALLSKY_SFC_SW_DWN: { "20240701": 19.06, "20240702": 10.66, "20240703": 18.45 },
      RH2M: { "20240701": 83.0, "20240702": 85.48, "20240703": 81.94 },
      WS2M: { "20240701": 1.76, "20240702": 1.76, "20240703": 1.96 },
      T2MDEW: { "20240701": 12.42, "20240702": 10.37, "20240703": 10.42 },
    },
  },
};

/** Réponse NASA POWER d'une année complète, valeurs constantes (journée d'été océanique humide). */
function nasaAnneeComplete(altitudeCellule: number, avecRayonnement = true): ReponseNasaPower {
  const cles: string[] = [];
  for (let i = 0; i < 365; i++) cles.push(new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10).replaceAll("-", ""));
  const p = (v: number) => Object.fromEntries(cles.map((k) => [k, v]));
  return {
    geometry: { coordinates: [3.0, 50.6, altitudeCellule] },
    properties: {
      parameter: {
        T2M_MAX: p(16),
        T2M_MIN: p(8),
        T2M: p(12),
        PRECTOTCORR: p(2),
        ALLSKY_SFC_SW_DWN: p(avecRayonnement ? 11 : -999),
        T2MDEW: p(8),
        RH2M: p(80),
        WS2M: p(2.5),
      },
    },
  };
}

describe("ET0 Penman-Monteith FAO-56", () => {
  it("exemple 18 de FAO-56 (Uccle, 6 juillet) : 3,9 mm/j", () => {
    // Données de l'exemple : 50°48' N, 100 m, Tmax 21,5, Tmin 12,3, ea 1,409 kPa, n = 9,25 h → Rs 22,07, u2 2,078 m/s
    const et0 = penmanMonteithEt0({ tmax: 21.5, tmin: 12.3, ea: 1.409, rs: 22.07, u2: 2.078, altitudeM: 100, lat: 50.8, doy: 187 });
    expect(et0).toBeCloseTo(3.88, 1);
  });

  it("pression de vapeur réelle : point de rosée (éq. 14), sinon humidité relative moyenne (éq. 19)", () => {
    // e°(12,3 °C) = 1,431 kPa (exemple 18)
    expect(pressionVapeurReelle(12.3, Number.NaN, 0, 0)).toBeCloseTo(1.431, 3);
    // es (21,5 / 12,3) = 1,997 kPa (exemple 18) ; HR 70 % → 1,398 kPa
    expect(pressionVapeurReelle(Number.NaN, 70, 21.5, 12.3)).toBeCloseTo(0.7 * 1.997, 2);
    expect(pressionVapeurReelle(Number.NaN, Number.NaN, 21.5, 12.3)).toBeNaN();
  });

  it("climat humide, vent faible : Hargreaves-Samani surestime par rapport à Penman-Monteith", () => {
    // Journée d'été nuageuse et humide à Lille (50,6° N, 15 juillet)
    const pm = penmanMonteithEt0({ tmax: 22, tmin: 13, ea: pressionVapeurReelle(13, Number.NaN, 0, 0), rs: 15, u2: 2, altitudeM: 30, lat: 50.6, doy: 196 });
    const hs = hargreavesEt0(22, 13, 50.6, 196);
    expect(hs).toBeGreaterThan(pm);
  });
});

describe("correction d'altitude (gradient −0,65 °C / 100 m)", () => {
  it("parcelle à 1091 m dans une cellule NASA POWER à 818 m : −1,8 °C", () => {
    expect(correctionAltitudeC(817.7, 1091)).toBeCloseTo(-1.78, 2);
    expect(correctionAltitudeC(500, 300)).toBeCloseTo(1.3, 5);
  });

  it("réponse figée : températures corrigées, ETP Penman-Monteith, correction signalée dans la source", () => {
    const { serie, source, et0Method } = serieNasaPower(NASA_AUVERGNE_JUILLET_2024, 45.6, 1091);
    expect(serie.dates).toEqual(["2024-07-01", "2024-07-02", "2024-07-03"]);
    expect(serie.tmean[0]).toBeCloseTo(15.49 - 1.776, 2);
    expect(serie.tmax[0]).toBeCloseTo(19.65 - 1.776, 2);
    expect(serie.tmin[2]).toBeCloseTo(10.73 - 1.776, 2);
    expect(serie.rain).toEqual([0.8, 0.36, 0.61]);
    expect(serie.radiationMj).toEqual([19.06, 10.66, 18.45]);
    // Journées fraîches et humides : ET0 modérée, plus forte le jour ensoleillé
    for (const e of serie.et0) {
      expect(e).toBeGreaterThan(0.5);
      expect(e).toBeLessThan(4);
    }
    expect(serie.et0[0]).toBeGreaterThan(serie.et0[1]);
    expect(et0Method).toMatch(/Penman-Monteith FAO-56/);
    expect(et0Method).not.toMatch(/Hargreaves/);
    expect(source).toMatch(/ETP Penman-Monteith FAO-56/);
    expect(source).toMatch(/corrigées de −1,8 °C/);
    expect(source).toMatch(/cellule 818 m, parcelle 1091 m/);
  });

  it("sans altitude de parcelle : pas de correction, mais l'altitude de la cellule est indiquée", () => {
    const { serie, source } = serieNasaPower(NASA_AUVERGNE_JUILLET_2024, 45.6, null);
    expect(serie.tmean[0]).toBe(15.49);
    expect(source).toMatch(/altitude moyenne 818 m\), non corrigées/);
  });

  it("rayonnement manquant (−999) : Hargreaves-Samani pour ces jours, signalé dans la méthode", () => {
    const sansRayonnement = serieNasaPower(nasaAnneeComplete(40, false), 50.6, 40);
    expect(sansRayonnement.et0Method).toMatch(/^Hargreaves-Samani/);
    expect(sansRayonnement.source).toMatch(/ETP Hargreaves-Samani/);

    const r = nasaAnneeComplete(40);
    const cles = Object.keys(r.properties.parameter.ALLSKY_SFC_SW_DWN);
    for (const k of cles.slice(0, 73)) r.properties.parameter.ALLSKY_SFC_SW_DWN[k] = -999;
    const mixte = serieNasaPower(r, 50.6, 40);
    expect(mixte.et0Method).toMatch(/^Penman-Monteith FAO-56.*Hargreaves-Samani \(FAO-56 éq. 52\) sur 20 % des jours/);
  });
});

describe("fetchClimate : repli NASA POWER après un 429 d'Open-Meteo", () => {
  it("demande les variables de Penman-Monteith, corrige l'altitude (IGN) et l'indique dans la source", async () => {
    const appels: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        appels.push(url);
        if (url.includes("open-meteo")) return new Response("quota", { status: 429 });
        if (url.includes("power.larc.nasa")) return json(nasaAnneeComplete(40));
        if (url.includes("data.geopf.fr")) return json({ elevations: [170] });
        return json({ erreur: "non simulé" }, 404);
      }),
    );
    const c = await fetchClimate(3.06, 50.63);
    expect(c.provider).toBe("nasa-power");
    expect(c.et0Method).toMatch(/Penman-Monteith FAO-56/);
    expect(c.source).toMatch(/corrigées de −0,8 °C .*cellule 40 m, parcelle 170 m/);
    expect(c.meanTempC).toBeCloseTo(12 - 0.845, 2);
    expect(c.solarRadiationMjM2Day).toBe(11);
    const nasa = appels.find((u) => u.includes("power.larc.nasa"))!;
    for (const v of ["ALLSKY_SFC_SW_DWN", "T2MDEW", "RH2M", "WS2M"]) expect(nasa).toContain(v);
    // Quota Open-Meteo épuisé : pas d'appel à son service d'altitude
    expect(appels.filter((u) => u.includes("open-meteo"))).toHaveLength(1);
  });

  it("altitude fournie par l'appelant : pas d'appel IGN", async () => {
    const appels: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        appels.push(url);
        if (url.includes("open-meteo")) return new Response("quota", { status: 429 });
        return json(nasaAnneeComplete(40));
      }),
    );
    const c = await fetchClimate(3.07, 50.64, 140);
    expect(c.source).toMatch(/parcelle 140 m/);
    expect(appels.some((u) => u.includes("geopf"))).toBe(false);
  });
});

describe("Open-Meteo : modèle et altitude", () => {
  it("modèle Best Match par défaut (pas de `models`), altitude transmise seulement si connue", () => {
    expect(urlOpenMeteo(2.9, 45.6)).not.toMatch(/models=|elevation=/);
    expect(urlOpenMeteo(2.9, 45.6, 1091.4)).toContain("&elevation=1091");
  });

  it("l'altitude de calcul renvoyée par Open-Meteo est indiquée dans la source", async () => {
    const dates = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10));
    const c = (v: number) => dates.map(() => v);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json({
          elevation: 1091,
          daily: {
            time: dates,
            temperature_2m_max: c(14),
            temperature_2m_min: c(2),
            temperature_2m_mean: c(8),
            precipitation_sum: c(3),
            et0_fao_evapotranspiration: c(1.8),
          },
        }),
      ),
    );
    const r = await fetchClimate(2.91, 45.61);
    expect(r.provider).toBe("open-meteo-era5");
    expect(r.source).toMatch(/altitude de calcul 1091 m/);
  });
});
