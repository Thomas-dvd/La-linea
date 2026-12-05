import { describe, expect, it } from "vitest";
import type { ParcelProfile } from "../programme2/profile";
import {
  ProjectModel, campaignScenarios, candidateOptions, currentRotationPlan, mixSuitability, optimizePlan, rankMixes,
  simulateCampaign, simulatePlan, syntheticYears, yearsFromDaily, historyFromProfile, heatFactor, type YearWeather,
} from "./index";

const RAIN = [50, 42, 45, 48, 60, 50, 52, 45, 48, 58, 55, 52];
const ET0 = [10, 20, 45, 72, 100, 120, 132, 112, 70, 36, 18, 10];
const T = [4, 5, 8, 10.5, 14, 17.5, 19.5, 19.5, 16, 12, 7.5, 4.5];

function beauce(hist: { year: number; code: string }[] = [{ year: 2026, code: "BTH" }]): ParcelProfile {
  return {
    parcel: { id_parc: "test", lat: 48.2, lon: 1.7, surface_ha: 10 },
    soil: { ph: 7.0, texture: { clay_pct: 24, silt_pct: 60, sand_pct: 16 }, drainage: { available_water_capacity_mm: 180, hydromorphic: false } },
    climate: {
      temperatures: { annual_mean_c: 11.3, monthly_mean_c: T },
      frost: { last_spring_frost_mm_dd: "04-10", first_autumn_frost_mm_dd: "10-30" },
      precipitation: { annual_mm: 645, monthly_mm: RAIN },
      evapotranspiration: { annual_etp_mm: 745, monthly_et0_mm: ET0 },
    },
    relief_and_environment: { slope_pct: 1 },
    history: { previous_crop: { year: hist[0]?.year ?? null, code_cultu: hist[0]?.code ?? null, label: null }, rotation_history: hist.map((h) => ({ year: h.year, code_cultu: h.code, label: "" })) },
  };
}

/** Dix années : une sur deux sèche en été (pluie de mai à août divisée par 4). */
function years(): YearWeather[] {
  return Array.from({ length: 10 }, (_, i) => {
    const dry = i % 2 === 0;
    return { year: 2016 + i, rainMm: RAIN.map((r, m) => (dry && m >= 4 && m <= 7 ? r / 4 : r)), et0Mm: ET0.map((e) => (dry ? e * 1.1 : e)), tMean: T.map((t) => (dry ? t + 1 : t)) };
  });
}

const model = (over: Partial<ConstructorParameters<typeof ProjectModel>[0]> = {}) => new ProjectModel({ profile: beauce(), years: years(), irrigable: false, ...over });

describe("Météo année par année", () => {
  it("agrège une série journalière en mois et ignore les années incomplètes", () => {
    const dates: string[] = [], t: number[] = [], r: number[] = [], e: number[] = [];
    for (let d = Date.UTC(2020, 0, 1); d < Date.UTC(2021, 2, 1); d += 86400000) {
      dates.push(new Date(d).toISOString().slice(0, 10));
      t.push(10); r.push(1); e.push(2);
    }
    const y = yearsFromDaily(dates, t, r, e);
    expect(y).toHaveLength(1);
    expect(y[0].year).toBe(2020);
    expect(y[0].rainMm[0]).toBe(31);
    expect(y[0].et0Mm[1]).toBe(58);
  });

  it("prend l'automne de l'année précédente pour une culture d'hiver", () => {
    const ys = years();
    const s = campaignScenarios(ys, "ble_tendre");
    expect(s[0].harvestYear).toBe(2017);
    expect(s[0].monthly.rainMm[9]).toBe(ys[0].rainMm[9]); // octobre 2016
    expect(s[0].monthly.rainMm[5]).toBe(ys[1].rainMm[5]); // juin 2017
    expect(campaignScenarios(ys, "mais_grain")).toHaveLength(10);
  });

  it("fabrique des années synthétiques sèches et humides quand la série manque", () => {
    const s = syntheticYears(beauce(), 0.25);
    expect(s).toHaveLength(10);
    const total = (y: YearWeather) => y.rainMm.reduce((a, b) => a + b, 0);
    expect(total(s[0])).toBeLessThan(total(s[9]));
  });
});

describe("Prévision d'une campagne", () => {
  it("donne une fourchette : le maïs en sec souffre des années sèches", () => {
    const m = model();
    const r = simulateCampaign(m, { kind: "crop", id: "mais_grain" }, historyFromProfile(m.input.profile), 2028, 0);
    expect(r.products[0].yield.p10).toBeLessThan(r.products[0].yield.p90 * 0.8);
    expect(r.limiting).toBe("Alimentation en eau");
  });

  it("l'irrigation stabilise le rendement mais coûte plus d'eau les années sèches", () => {
    const m = model({ irrigable: true });
    const r = simulateCampaign(m, { kind: "crop", id: "mais_grain" }, historyFromProfile(m.input.profile), 2028, 0);
    expect(r.irrigationMm).not.toBeNull();
    expect(r.irrigationMm!.p90).toBeGreaterThan(r.irrigationMm!.p10);
    expect(r.products[0].yield.p10).toBeGreaterThan(9);
  });

  it("simule une culture associée espèce par espèce", () => {
    const m = model();
    const r = simulateCampaign(m, { kind: "mix", id: "ble_pois" }, historyFromProfile(m.input.profile), 2028, 0);
    expect(r.products.map((p) => p.cropId)).toEqual(["ble_tendre", "pois"]);
    const ble = simulateCampaign(m, { kind: "crop", id: "ble_tendre" }, historyFromProfile(m.input.profile), 2028, 0);
    // Le blé associé produit environ 72 % du blé pur
    expect(r.products[0].yield.mean / ble.products[0].yield.mean).toBeCloseTo(0.72, 1);
  });

  it("recale le potentiel sur les rendements mesurés de l'exploitant", () => {
    const ref = model().potential("ble_tendre", false);
    const m = model({ measuredYields: { ble_tendre: 9 } });
    expect(m.potential("ble_tendre", false)).toBeGreaterThan(ref);
  });

  it("pénalise le blé sur blé et récompense le blé après pois", () => {
    const m = model();
    const surBle = simulateCampaign(m, { kind: "crop", id: "ble_tendre" }, [{ year: 2027, code: "BTH" }], 2028, 0);
    const surPois = simulateCampaign(m, { kind: "crop", id: "ble_tendre" }, [{ year: 2027, code: "PPR" }], 2028, 0);
    expect(surPois.margin.mean).toBeGreaterThan(surBle.margin.mean);
  });
});

describe("Culture mixte", () => {
  it("un mélange ne vaut pas mieux que son espèce la moins adaptée", () => {
    expect(mixSuitability([90, 90])).toBe(90);
    expect(mixSuitability([95, 30])).toBe(38);
  });

  it("classe les associations avec une marge prévue pour chacune", () => {
    const r = rankMixes(model(), 2028);
    expect(r.length).toBeGreaterThan(10);
    expect(r.every((x) => Number.isFinite(x.result.margin.mean))).toBe(true);
    expect(r[0].result.score).toBeGreaterThanOrEqual(r[r.length - 1].result.score);
  });
});

describe("Projet pluriannuel", () => {
  it("accepte n'importe quel horizon, d'une seule campagne à 15 ans", () => {
    const m = model();
    for (const horizon of [1, 4, 15]) {
      const plan = optimizePlan(m, { horizon, firstHarvestYear: 2028, prudence: 0.5, includeMixes: true, includeNiche: false });
      expect(plan).toHaveLength(horizon);
      const sim = simulatePlan(m, plan, 2028, 300);
      expect(sim.campaigns).toHaveLength(horizon);
      expect(sim.cumulative.p10).toBeLessThanOrEqual(sim.cumulative.p90);
    }
  });

  it("alterne les cultures au lieu de répéter la plus rentable", () => {
    const plan = optimizePlan(model(), { horizon: 6, firstHarvestYear: 2028, prudence: 0.5, includeMixes: true, includeNiche: false });
    const ids = plan.map((o) => o.id);
    expect(new Set(ids).size).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < ids.length; i++) if (ids[i] === "colza") expect(ids[i - 1]).not.toBe("colza");
  });

  it("respecte les campagnes imposées par l'exploitant", () => {
    const plan = optimizePlan(model(), { horizon: 3, firstHarvestYear: 2028, prudence: 0, includeMixes: true, includeNiche: false, fixed: { 1: { kind: "mix", id: "ble_feverole" } } });
    expect(plan[1]).toEqual({ kind: "mix", id: "ble_feverole" });
  });

  it("fait mieux que la monoculture de blé sur six ans", () => {
    const m = model();
    const best = simulatePlan(m, optimizePlan(m, { horizon: 6, firstHarvestYear: 2028, prudence: 0, includeMixes: true, includeNiche: false }), 2028, 500);
    const mono = simulatePlan(m, Array.from({ length: 6 }, () => ({ kind: "crop" as const, id: "ble_tendre" })), 2028, 500);
    expect(best.cumulative.mean).toBeGreaterThan(mono.cumulative.mean);
  });

  it("prolonge la rotation actuelle de la parcelle", () => {
    const p = beauce([{ year: 2026, code: "BTH" }, { year: 2025, code: "CZH" }]);
    const plan = currentRotationPlan(p, 4);
    expect(plan.map((o) => o.id)).toEqual(["colza", "ble_tendre", "colza", "ble_tendre"]);
  });

  it("exclut les cultures de niche si on le demande", () => {
    expect(candidateOptions({ includeMixes: true, includeNiche: false }).some((o) => o.id === "lentille" || o.id === "ble_lentille")).toBe(false);
    expect(candidateOptions({ includeMixes: true, includeNiche: true }).some((o) => o.id === "ble_lentille")).toBe(true);
  });
});

describe("Robustesse", () => {
  it("reconstruit l'évaporation mensuelle quand seul le total annuel est connu", () => {
    const p = beauce();
    delete p.climate.evapotranspiration.monthly_et0_mm;
    const ys = syntheticYears(p, 0.2);
    expect(ys).toHaveLength(10);
    const m = new ProjectModel({ profile: p, years: ys, irrigable: false });
    const r = simulateCampaign(m, { kind: "crop", id: "ble_tendre" }, [], 2028, 0);
    expect(Number.isFinite(r.margin.mean)).toBe(true);
  });

  it("refuse de calculer sans aucune année météo", () => {
    expect(() => new ProjectModel({ profile: beauce(), years: [], irrigable: false })).toThrow();
  });
});

describe("Chaleur pour mûrir", () => {
  it("pénalise le maïs quand l'été est trop frais", () => {
    const p = beauce();
    const frais = { ...p, climate: { ...p.climate, temperatures: { ...p.climate.temperatures, monthly_mean_c: T.map((x) => x - 4) } } };
    expect(heatFactor(p, "mais_grain")).toBe(1);
    expect(heatFactor(frais, "mais_grain")).toBeLessThan(0.7);
    expect(heatFactor(frais, "ble_tendre")).toBe(1);
  });
});
