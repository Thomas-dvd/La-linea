import { describe, expect, it } from "vitest";
import type { SiteDiagnostic } from "../types";
import { CROPS } from "./crops";
import { defaultAssumptions, evaluateOption, type ParcelContext } from "./economics";
import { optimize, summarize, DEFAULT_CONSTRAINTS } from "./optimizer";
import { assessCrop } from "./suitability";
import { fitPlane } from "../../../Soildata/relief";
import { summarizeClimate, hargreavesEt0 } from "../../../Soildata/climate";
import { textureClass } from "../../../Soildata/soil";

const diag: SiteDiagnostic = {
  soil: { ph: 7.6, clayPct: 30, sandPct: 25, siltPct: 45, socGkg: 12, nitrogenGkg: 1.2, bulkDensity: 1.4, textureClass: "Limon argileux", source: "test" },
  climate: {
    years: 10, periodLabel: "2015–2024", annualRainMm: 650, growingRainMm: 300, annualEt0Mm: 950, summerDeficitMm: 330,
    meanTempC: 13.5, gddWinterCrops: 2300, gddSummerCrops: 1900, frostDaysPerYear: 25, lastSpringFrostDoy: 85,
    firstAutumnFrostDoy: 320, heatDaysPerYear: 9, heavyRainDaysPerYear: 2, sunshineHoursPerYear: 2200, rainVariability: 0.3, monthly: [], source: "test",
  },
  relief: { elevationM: 200, slopePct: 3, aspectDeg: 180, aspectLabel: "Sud", source: "test" },
  errors: [], fetchedAt: "",
};

const ctx = (id: string, area: number, prev?: string, irrigable = false): ParcelContext => ({
  parcelId: id, name: id, areaHa: area, irrigable, previousCropId: prev, currentCropId: prev,
  suitability: Object.fromEntries(CROPS.map((c) => [c.id, assessCrop(c, diag, irrigable)])),
});

describe("moteur TERRA", () => {
  it("calcule une marge finie pour chaque culture", () => {
    const a = defaultAssumptions();
    for (const c of CROPS) {
      const ev = evaluateOption(ctx("p", 10), c.id, false, a);
      expect(Number.isFinite(ev.marginPerHa)).toBe(true);
    }
  });

  it("l'irrigation consomme de l'électricité et la chiffre", () => {
    const ev = evaluateOption(ctx("p", 10, undefined, true), "mais_grain", true, defaultAssumptions());
    expect(ev.waterM3PerHa).toBe(2000);
    expect(ev.kWhPerHa).toBeCloseTo(1200);
    expect(ev.energyCostPerHa).toBeCloseTo(1200 * 0.2 + 2000 * 0.08);
  });

  it("bloque un retour trop rapide du colza", () => {
    const ev = evaluateOption(ctx("p", 5, "colza"), "colza", false, defaultAssumptions());
    expect(ev.blocked).toMatch(/Retour trop rapide/);
  });

  it("respecte la part maximale par culture et conserve la surface", () => {
    const parcels = [ctx("a", 12, "ble_tendre"), ctx("b", 8, "ble_tendre"), ctx("c", 15, "tournesol"), ctx("d", 6, "ble_dur"), ctx("e", 9, "orge_hiver")];
    const r = optimize(parcels, defaultAssumptions(), "marge", { ...DEFAULT_CONSTRAINTS, maxCropShare: 0.35 });
    expect(r.plan).not.toBeNull();
    const total = Object.values(r.plan!.cropShares).reduce((s, x) => s + x, 0);
    expect(total).toBeCloseTo(1);
    expect(r.plan!.areaHa).toBeCloseTo(50);
    if (r.ok) for (const p of Object.values(r.plan!.cropShares)) expect(p).toBeLessThanOrEqual(0.35 + 1e-9);
  });

  it("une seule parcelle : plan admissible et explication, pas d'échec sur la part maximale", () => {
    for (const obj of ["marge", "diversite", "resilience"] as const) {
      const r = optimize([ctx("a", 17.9, "betterave")], defaultAssumptions(), obj);
      expect(r.ok).toBe(true);
      expect(r.plan!.warnings.join()).not.toMatch(/autorisés/);
      expect(r.notes!.join()).toMatch(/Une seule parcelle/);
    }
  });

  it("deux parcelles inégales : la part maximale est relevée à la plus grande parcelle", () => {
    const r = optimize([ctx("a", 12, "ble_tendre"), ctx("b", 8, "tournesol")], defaultAssumptions(), "marge");
    expect(r.ok).toBe(true);
    expect(r.effectiveMaxCropShare).toBeCloseTo(0.6);
  });

  it("le mode diversité augmente la diversité sans passer sous le plancher de marge", () => {
    const parcels = ["a", "b", "c", "d", "e", "f"].map((id, i) => ctx(id, 5 + i, "ble_tendre"));
    const a = defaultAssumptions();
    const m = optimize(parcels, a, "marge", { ...DEFAULT_CONSTRAINTS, maxCropShare: 1 });
    const d = optimize(parcels, a, "diversite", { ...DEFAULT_CONSTRAINTS, maxCropShare: 1, minMarginRatio: 0.85 });
    expect(d.plan!.diversityIndex).toBeGreaterThanOrEqual(m.plan!.diversityIndex);
    expect(d.plan!.marginEUR).toBeGreaterThanOrEqual(m.plan!.marginEUR * 0.85 - 1);
  });

  it("est déterministe", () => {
    const parcels = [ctx("a", 12, "ble_tendre"), ctx("b", 8, "tournesol"), ctx("c", 15, "ble_dur")];
    const r1 = optimize(parcels, defaultAssumptions(), "resilience");
    const r2 = optimize(parcels, defaultAssumptions(), "resilience");
    expect(r1.plan!.assignments.map((x) => x.cropId)).toEqual(r2.plan!.assignments.map((x) => x.cropId));
  });

  it("le choc sécheresse réduit la marge", () => {
    const parcels = [ctx("a", 10, "tournesol")];
    const s = summarize(parcels, [{ cropId: "ble_tendre", irrigated: false }], defaultAssumptions());
    const base = s.stress.find((x) => x.id === "base")!.marginEUR;
    const dry = s.stress.find((x) => x.id === "secheresse")!.marginEUR;
    expect(dry).toBeLessThan(base);
  });

  it("signale l'absence de solution", () => {
    const r = optimize([ctx("a", 10)], defaultAssumptions(), "marge", { ...DEFAULT_CONSTRAINTS, minSuitability: 101 });
    expect(r.ok).toBe(false);
    expect(r.plan).toBeNull();
  });
});

describe("données", () => {
  it("ajuste un plan incliné vers le sud", () => {
    const pts = [];
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) pts.push({ x: x * 20, y: y * 20, z: 100 + y * 20 * 0.05 });
    const r = fitPlane(pts);
    expect(r.slopePct).toBeCloseTo(5, 1);
    expect(r.aspectDeg).toBeCloseTo(180, 0);
  });

  it("résume une série climatique", () => {
    const dates: string[] = [];
    const start = Date.UTC(2020, 0, 1);
    for (let i = 0; i < 366 * 2; i++) dates.push(new Date(start + i * 86400000).toISOString().slice(0, 10));
    const s = summarizeClimate({ dates, tmax: dates.map(() => 20), tmin: dates.map(() => 5), tmean: dates.map(() => 12), rain: dates.map(() => 2), et0: dates.map(() => 2.5) }, "t");
    expect(s.years).toBeGreaterThanOrEqual(1);
    expect(s.annualRainMm).toBeGreaterThan(700);
    expect(s.frostDaysPerYear).toBe(0);
  });

  it("ET0 Hargreaves plausible en juillet à 43°N", () => {
    const e = hargreavesEt0(30, 16, 43.3, 196);
    expect(e).toBeGreaterThan(4);
    expect(e).toBeLessThan(8);
  });

  it("classe les textures", () => {
    expect(textureClass(45, 20, 35)).toBe("Argile");
    expect(textureClass(8, 88, 4)).toBe("Sable");
  });
});

describe("Part maximale par culture et découpage en parcelles", () => {
  it("ramène la contrainte au minimum atteignable au lieu d'échouer", async () => {
    const { minAchievableShare } = await import("./optimizer");
    expect(minAchievableShare([{ areaHa: 10 } as never])).toBe(1);
    expect(minAchievableShare([{ areaHa: 6 } as never, { areaHa: 4 } as never])).toBeCloseTo(0.6);
  });
});
