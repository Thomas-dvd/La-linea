import { afterEach, describe, expect, it, vi } from "vitest";
import { jsPDF } from "jspdf";
import { fetchClimate, summarizeClimate, type DailySeries } from "../../../Soildata/climate";
import { ASSOCIATIONS, rankAssociations, scoreAssociation } from "./associations";
import { estimateAwcMm, normalizeProfile, recommendCatchCrops, recommendCrops, type ParcelProfile } from "./programme2";
import { buildReportPdf, safe } from "../report/reportPdf";
import type { SiteDiagnostic } from "../types";

/** Apports de la branche Recommendation de Thomas : climat, cailloux, associations, rapport PDF. */

function series(years: number, opts: { nanEvery?: number; dryJuly?: boolean } = {}): DailySeries {
  const s: DailySeries = { dates: [], tmax: [], tmin: [], tmean: [], rain: [], et0: [], windSpeedKmh: [], windGustKmh: [], windDirDeg: [] };
  for (let y = 2015; y < 2015 + years; y++) {
    for (let d = new Date(Date.UTC(y, 0, 1)); d.getUTCFullYear() === y; d.setUTCDate(d.getUTCDate() + 1)) {
      const i = s.dates.length, m = d.getUTCMonth() + 1;
      s.dates.push(d.toISOString().slice(0, 10));
      const t = 4 + 8 * Math.sin(((m - 4) / 12) * 2 * Math.PI) + 8;
      s.tmean.push(opts.nanEvery && i % opts.nanEvery === 0 ? NaN : t);
      s.tmax.push(t + 6);
      s.tmin.push(t - 6);
      s.rain.push(opts.nanEvery && i % opts.nanEvery === 1 ? NaN : opts.dryJuly && m === 7 ? 0 : i % 3 === 0 ? 5 : 0);
      s.et0.push(2);
      s.windSpeedKmh!.push(12);
      s.windGustKmh!.push(i === 40 ? 95 : 40);
      s.windDirDeg!.push(260);
    }
  }
  return s;
}

describe("climat (Soildata/climate.ts de Thomas)", () => {
  it("ignore les valeurs manquantes (NaN) au lieu de fausser les moyennes", () => {
    const c = summarizeClimate(series(3, { nanEvery: 50 }), "test");
    expect(Number.isFinite(c.meanTempC)).toBe(true);
    expect(Number.isFinite(c.annualRainMm)).toBe(true);
    expect(c.monthly.every((m) => Number.isFinite(m.tMean) && Number.isFinite(m.rainMm))).toBe(true);
  });

  it("calcule extrêmes, périodes sèches et vent", () => {
    const c = summarizeClimate(series(3, { dryJuly: true }), "test");
    expect(c.maxConsecutiveDryDays).toBeGreaterThanOrEqual(31);
    expect(c.droughtEventsPerYear).toBeGreaterThanOrEqual(1);
    expect(c.minExtremeC).toBeLessThan(c.maxExtremeC!);
    expect(c.windMaxGustKmh).toBe(95);
    expect(c.windDominantDirDeg).toBe(260);
  });
});

describe("collecte Open-Meteo", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("si une variable enrichie est refusée (400), garde Open-Meteo avec les variables de base", async () => {
    const s = series(2);
    const daily = { time: s.dates, temperature_2m_max: s.tmax, temperature_2m_min: s.tmin, temperature_2m_mean: s.tmean, precipitation_sum: s.rain, et0_fao_evapotranspiration: s.et0, sunshine_duration: s.dates.map(() => 30000) };
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      if (url.includes("wind_speed_10m_mean")) return new Response("{}", { status: 400 });
      return new Response(JSON.stringify({ daily }), { status: 200 });
    });
    const c = await fetchClimate(3.21, 45.91);
    expect(c.source).toMatch(/Open-Meteo/);
    expect(urls).toHaveLength(2);
    expect(c.windMeanSpeedKmh).toBeNull();
    expect(Number.isFinite(c.annualRainMm)).toBe(true);
  });
});

describe("cailloux et réserve utile", () => {
  it("réduit la réserve utile en proportion des cailloux", () => {
    expect(estimateAwcMm(20, 20)).toBe(190);
    expect(estimateAwcMm(20, 20, 30)).toBe(133);
    expect(estimateAwcMm(20, 20, 95)).toBe(38); // plafonné à 80 % de cailloux
  });
});

const diag = (ph: number, growingRainMm: number): SiteDiagnostic => ({
  soil: { ph, clayPct: 22, sandPct: 30, siltPct: 48, socGkg: 12, nitrogenGkg: 1.2, bulkDensity: 1.4, textureClass: "Limon", source: "t" },
  climate: {
    years: 10, periodLabel: "", annualRainMm: 700, growingRainMm, annualEt0Mm: 800, summerDeficitMm: 250, meanTempC: 11.5, gddWinterCrops: 2100,
    gddSummerCrops: 1600, frostDaysPerYear: 40, lastSpringFrostDoy: 100, firstAutumnFrostDoy: 300, heatDaysPerYear: 5, heavyRainDaysPerYear: 2,
    sunshineHoursPerYear: 1800, rainVariability: 0.2, monthly: [], source: "t",
  },
  relief: { elevationM: 150, slopePct: 2, aspectDeg: 180, aspectLabel: "Sud", source: "t" },
  errors: [], fetchedAt: "",
});

describe("associations de plein champ (catalogue de Thomas)", () => {
  it("ajoute les associations sans doublon d'identifiant", () => {
    const ids = ASSOCIATIONS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ["ble_feverole", "luzerne_dactyle", "avoine_lupin", "ble_dur_pois_chiche"]) expect(ids).toContain(id);
  });

  it("écarte le lupin des sols calcaires et le conseille en sol acide", () => {
    const a = ASSOCIATIONS.find((x) => x.id === "avoine_lupin")!;
    expect(scoreAssociation(a, diag(8.2, 350), false).score).toBeLessThan(scoreAssociation(a, diag(5.8, 350), false).score);
  });

  it("classe les associations de grandes cultures", () => {
    const r = rankAssociations(diag(6.8, 350), false, "grandes cultures");
    expect(r.length).toBeGreaterThan(12);
    expect(r.every((x) => x.assoc.scale === "grandes cultures")).toBe(true);
  });
});

describe("rapport PDF", () => {
  const profile: ParcelProfile = {
    parcel: { id_parc: "P1", lat: 48.2, lon: 1.7, surface_ha: 12.5 },
    soil: { ph: 7.1, texture: { clay_pct: 24, silt_pct: 60, sand_pct: 16, texture_class: "Limon" }, drainage: { available_water_capacity_mm: 70, hydromorphic: false } },
    climate: {
      temperatures: { annual_mean_c: 11.3, monthly_mean_c: [4, 5, 8, 10.5, 14, 17.5, 19.5, 19.5, 16, 12, 7.5, 4.5] },
      frost: { last_spring_frost_mm_dd: "04-10", first_autumn_frost_mm_dd: "10-30" },
      precipitation: { annual_mm: 620, monthly_mm: [50, 42, 45, 48, 60, 50, 52, 45, 48, 58, 55, 52] },
      evapotranspiration: { annual_etp_mm: 750, monthly_et0_mm: [10, 20, 45, 72, 100, 120, 132, 112, 70, 36, 18, 10] },
      wind: { mean_speed_kmh: 14, max_gust_kmh: 90, dominant_direction_deg: 250 },
    },
    history: { previous_crop: { year: 2024, code_cultu: "BTH", label: "Blé tendre" }, rotation_history: [{ year: 2024, code_cultu: "BTH", label: "Blé tendre" }] },
  };

  it("produit 2 pages avec les cultures, les associations et le calendrier", () => {
    const crops = recommendCrops(profile, { limit: 6 });
    const doc = buildReportPdf(jsPDF, {
      name: "Grande pièce", profile, crops, associations: rankAssociations(diag(7.1, 300), false, "grandes cultures"),
      catchCrops: recommendCatchCrops(profile, crops[0].cropId), irrigable: false,
      geometry: { type: "Polygon", coordinates: [[[1.7, 48.2], [1.71, 48.2], [1.71, 48.21], [1.7, 48.2]]] },
    });
    expect(doc.getNumberOfPages()).toBe(2);
    const raw = doc.output();
    expect(raw).toContain("Grande pi");
    expect(raw).toContain(safe(crops[0].label).slice(0, 5));
  });

  it("affiche la réserve utile harmonisée, pas celle de l'horizon de surface", () => {
    expect(normalizeProfile(profile).soil.drainage!.available_water_capacity_mm).toBe(190);
  });

  it("remplace les caractères hors de la police intégrée", () => {
    expect(safe("Blé — œuf « ok » → 2 ≥ 1")).toBe('Blé - oeuf " ok " -> 2 >= 1');
  });
});
