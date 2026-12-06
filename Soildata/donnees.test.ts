import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  convertirSoilGrids,
  eauUtileSaxtonRawls,
  extractLayerMean,
  libelleDrainage,
  profilDepuisSoilGrids,
  reserveUtile,
  SOILGRIDS_D_FACTOR,
  textureClass,
  type SoilGridsResponse,
} from "./soil";
import { cleCacheClimat, fetchClimate, hargreavesEt0, lireCacheClimat, reinitialiserBlocageOpenMeteo } from "./climate";
import { fitPlane } from "./relief";
import { estValeurType } from "./profile";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function stockageMemoire() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    m,
  };
}

beforeEach(() => {
  reinitialiserBlocageOpenMeteo();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const HORIZONS: [string, number, number][] = [
  ["0-5cm", 0, 5],
  ["5-15cm", 5, 15],
  ["15-30cm", 15, 30],
  ["30-60cm", 30, 60],
  ["60-100cm", 60, 100],
];

/** Réponse SoilGrids aux unités stockées (valeurs brutes identiques à chaque horizon, sauf `profond`). */
function reponseSoilGrids(brutes: Record<string, number>, profond: Record<string, number> = {}, avecFacteur = true): SoilGridsResponse {
  return {
    properties: {
      layers: Object.entries(brutes).map(([name, v]) => ({
        name,
        ...(avecFacteur ? { unit_measure: { d_factor: SOILGRIDS_D_FACTOR[name as keyof typeof SOILGRIDS_D_FACTOR] } } : {}),
        depths: HORIZONS.map(([label, top, bottom]) => ({
          label,
          range: { top_depth: top, bottom_depth: bottom },
          values: { mean: top >= 30 && profond[name] != null ? profond[name] : v },
        })),
      })),
    },
  };
}

// Valeurs brutes (unités stockées SoilGrids) d'un limon franc type
const BRUTES = { phh2o: 65, clay: 200, sand: 400, silt: 400, soc: 150, nitrogen: 150, bdod: 135, cec: 150, cfvo: 50 };

describe("SoilGrids : conversions d'unités (FAQ ISRIC)", () => {
  it("convertit chaque propriété dans l'unité usuelle", () => {
    const p = profilDepuisSoilGrids(reponseSoilGrids(BRUTES))!;
    expect(p.ph).toBeCloseTo(6.5); // pH×10
    expect(p.clayPct).toBeCloseTo(20); // g/kg → %
    expect(p.sandPct).toBeCloseTo(40);
    expect(p.siltPct).toBeCloseTo(40);
    expect(p.socGkg).toBeCloseTo(15); // dg/kg → g/kg
    expect(p.nitrogenGkg).toBeCloseTo(1.5); // cg/kg → g/kg
    expect(p.bulkDensity).toBeCloseTo(1.35); // cg/cm³ → g/cm³
    expect(p.cec).toBeCloseTo(15); // mmol(c)/kg → cmol(c)/kg
    expect(p.coarseFragmentsPct).toBeCloseTo(5); // ‰ vol → % vol
    expect(p.organicMatterPct).toBeCloseTo(15 * 0.1724, 2); // van Bemmelen
  });

  it("sans d_factor dans la réponse, applique le facteur documenté", () => {
    const p = profilDepuisSoilGrids(reponseSoilGrids(BRUTES, {}, false))!;
    expect(p.nitrogenGkg).toBeCloseTo(1.5);
    expect(p.bulkDensity).toBeCloseTo(1.35);
    expect(convertirSoilGrids("nitrogen", 150, 0)).toBeCloseTo(1.5);
    expect(() => convertirSoilGrids("inconnu", 1)).toThrow(/facteur/);
  });

  it("les propriétés de surface ne mélangent pas les horizons profonds", () => {
    const r = reponseSoilGrids(BRUTES, { clay: 500 });
    expect(extractLayerMean(r, "clay")).toBeCloseTo(20);
    expect(extractLayerMean(r, "clay", 100)).toBeCloseTo((20 * 30 + 50 * 70) / 100);
  });

  it("une propriété absente vaut null, et non 0 présenté comme mesuré", () => {
    const { soc: _soc, nitrogen: _n, ...sansCarbone } = BRUTES;
    const p = profilDepuisSoilGrids(reponseSoilGrids(sansCarbone))!;
    expect(p.socGkg).toBeNull();
    expect(p.nitrogenGkg).toBeNull();
    expect(p.organicMatterPct).toBeNull();
  });
});

describe("texture : triangle USDA", () => {
  const cas: [number, number, number, RegExp][] = [
    // argile, sable, limon
    [5, 90, 5, /USDA sand\)/],
    [5, 80, 15, /USDA loamy sand/],
    [10, 65, 25, /USDA sandy loam/],
    [20, 40, 40, /USDA loam\)/],
    [15, 20, 65, /USDA silt loam/],
    [5, 5, 90, /USDA silt\)/],
    [25, 60, 15, /USDA sandy clay loam/],
    [33, 33, 34, /USDA clay loam/],
    [33, 10, 57, /USDA silty clay loam/],
    [40, 50, 10, /USDA sandy clay/],
    [45, 5, 50, /USDA silty clay\)/],
    [60, 20, 20, /USDA clay\)/],
  ];
  it.each(cas)("argile %d, sable %d, limon %d", (c, sa, si, attendu) => {
    expect(textureClass(c, sa, si)).toMatch(attendu);
  });

  it("ramène les fractions à 100 avant de classer", () => {
    expect(textureClass(24 * 0.9, 24 * 0.9, 52 * 0.9)).toBe(textureClass(24, 24, 52));
    expect(textureClass(0, 0, 0)).toBe("Indéterminée");
  });

  it("libellé de drainage accentué", () => {
    expect(libelleDrainage("modere")).toBe("modéré");
    expect(libelleDrainage(null)).toBeNull();
  });
});

describe("réserve utile : Saxton & Rawls (2006)", () => {
  // Valeurs de contrôle : tableau de classes de l'article (MO 2,5 %) : sable 0,05 ; loam 0,14 ; argile 0,12 m³/m³
  it("retrouve l'eau utile des classes de référence", () => {
    expect(eauUtileSaxtonRawls(88, 5, 2.5)).toBeCloseTo(0.05, 2);
    expect(eauUtileSaxtonRawls(40, 20, 2.5)).toBeCloseTo(0.14, 2);
    expect(eauUtileSaxtonRawls(25, 50, 2.5)).toBeCloseTo(0.12, 2);
  });

  it("intègre sur 100 cm et déduit les cailloux", () => {
    const h = { epaisseurCm: 100, sandPct: 40, clayPct: 20, organicMatterPct: 2.5, coarsePct: 0 };
    const ru = reserveUtile([h]);
    expect(ru.mm).toBeCloseTo(eauUtileSaxtonRawls(40, 20, 2.5) * 1000, 6);
    expect(ru.prolonge).toBe(false);
    expect(reserveUtile([{ ...h, coarsePct: 20 }]).mm).toBeCloseTo(ru.mm * 0.8, 6);
  });

  it("signale le prolongement quand les horizons profonds manquent", () => {
    const ru = reserveUtile([{ epaisseurCm: 30, sandPct: 40, clayPct: 20, organicMatterPct: 2.5, coarsePct: 0 }]);
    expect(ru.prolonge).toBe(true);
    expect(ru.mm).toBeCloseTo(eauUtileSaxtonRawls(40, 20, 2.5) * 1000, 6);
  });

  it("le profil indique méthode et profondeur", () => {
    const p = profilDepuisSoilGrids(reponseSoilGrids(BRUTES))!;
    expect(p.awcDepthCm).toBe(100);
    expect(p.awcMethod).toMatch(/Saxton & Rawls/);
    expect(p.availableWaterCapacityMm).toBeGreaterThan(100);
    expect(p.availableWaterCapacityMm).toBeLessThan(160);
  });
});

/** Réponse NASA POWER d'une année complète (température constante). */
function nasaAnnee(t: number) {
  const cles: string[] = [];
  for (let i = 0; i < 365; i++) cles.push(new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10).replaceAll("-", ""));
  const p = (v: number) => Object.fromEntries(cles.map((k) => [k, v]));
  return { properties: { parameter: { T2M_MAX: p(t + 6), T2M_MIN: p(t - 6), T2M: p(t), PRECTOTCORR: p(2) } } };
}

describe("climat : cache local et source", () => {
  it("une même parcelle garde les mêmes chiffres d'une session à l'autre", async () => {
    const stockage = stockageMemoire();
    vi.stubGlobal("localStorage", stockage);
    vi.stubGlobal("sessionStorage", stockageMemoire());
    let t = 10;
    const fetchSimule = vi.fn(async (url: string) =>
      url.includes("open-meteo") ? new Response("quota", { status: 429 }) : json(nasaAnnee(t++)),
    );
    vi.stubGlobal("fetch", fetchSimule);

    const a = await fetchClimate(3.4567, 45.1234);
    expect(a.provider).toBe("nasa-power");
    expect(a.et0Method).toMatch(/Hargreaves/);
    expect(stockage.m.has(cleCacheClimat(3.4567, 45.1234))).toBe(true);
    const n = fetchSimule.mock.calls.length;

    // Coordonnées arrondies à 0,01° : même entrée, aucun appel réseau, mêmes chiffres
    const b = await fetchClimate(3.4589, 45.1201);
    expect(fetchSimule.mock.calls.length).toBe(n);
    expect(b).toEqual(a);
  });

  it("une entrée périmée est ignorée", () => {
    const stockage = stockageMemoire();
    vi.stubGlobal("localStorage", stockage);
    const fin = new Date().getFullYear() - 1;
    const resume = { monthly: Array.from({ length: 12 }, () => ({})) };
    const entree = (date: string, periode: string) => JSON.stringify({ date, periode, resume });
    const cle = cleCacheClimat(1, 45);
    stockage.setItem(cle, entree(new Date().toISOString(), `${fin - 9}–${fin}`));
    expect(lireCacheClimat(1, 45)).not.toBeNull();
    stockage.setItem(cle, entree(new Date(Date.now() - 31 * 86400000).toISOString(), `${fin - 9}–${fin}`));
    expect(lireCacheClimat(1, 45)).toBeNull();
    stockage.setItem(cle, entree(new Date().toISOString(), `${fin - 10}–${fin - 1}`));
    expect(lireCacheClimat(1, 45)).toBeNull();
  });

  it("Open-Meteo disponible : source ERA5 et ETP Penman-Monteith FAO-56", async () => {
    vi.stubGlobal("localStorage", stockageMemoire());
    const dates = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10));
    const c = (v: number) => dates.map(() => v);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json({
          daily: {
            time: dates,
            temperature_2m_max: c(18),
            temperature_2m_min: c(6),
            temperature_2m_mean: c(12),
            precipitation_sum: c(2),
            et0_fao_evapotranspiration: c(2.5),
          },
        }),
      ),
    );
    const r = await fetchClimate(5.111, 44.111);
    expect(r.provider).toBe("open-meteo-era5");
    expect(r.et0Method).toMatch(/Penman-Monteith FAO-56/);
    expect(r.annualRainMm - r.annualEt0Mm).toBeCloseTo(365 * (2 - 2.5));
  });

  it("Hargreaves-Samani : rayonnement Ra de l'exemple 8 de FAO-56 (3 septembre, 20° S, Ra = 32,2 MJ/m²/j)", () => {
    // Éq. 52 avec Ra de l'exemple 8 (j 246, latitude −20°) : 0,0023 × (20 + 17,8) × √10 × 0,408 × 32,2
    expect(hargreavesEt0(25, 15, -20, 246)).toBeCloseTo(0.0023 * 37.8 * Math.sqrt(10) * 0.408 * 32.2, 1);
  });
});

describe("relief : pente en %", () => {
  it("un plan qui descend de 5 m sur 100 m vers le sud donne 5 % exposé sud", () => {
    const pts = [];
    for (const x of [-50, 0, 50]) for (const y of [-50, 0, 50]) pts.push({ x, y, z: 100 + 0.05 * y });
    const r = fitPlane(pts);
    expect(r.slopePct).toBeCloseTo(5, 6);
    expect(r.aspectDeg).toBeCloseTo(180, 6);
  });
});

describe("origine des valeurs", () => {
  it("reconnaît les valeurs types par section", () => {
    expect(estValeurType({ origins: { soil: "valeur_type", climate: "service" } }, "soil")).toBe(true);
    expect(estValeurType({ origins: { soil: "valeur_type", climate: "service" } }, "climate")).toBe(false);
    expect(estValeurType({ fallback_sources: ["relief"] }, "relief")).toBe(true);
    expect(estValeurType({ errors: { history: "x" } }, "history")).toBe(true);
    expect(estValeurType(null, "soil")).toBe(false);
  });
});
