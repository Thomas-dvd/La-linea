import { describe, expect, it } from "vitest";
import { compareImpact, farmImpactSummary, formatFr, ghgPerKgN, IMPACT_REFS } from "./impact";
import type { ParcelProfile } from "./profile";

/** Parcelle type de plateau limoneux (Beauce), même jeu de données que programme2.test.ts. */
function beauce(over: Partial<{ prev: string; hist: string[] }> = {}): ParcelProfile {
  const hist = over.hist ?? [over.prev ?? "BTH"];
  return {
    parcel: { id_parc: "test", lat: 48.2, lon: 1.7, surface_ha: 10 },
    soil: {
      ph: 7.2,
      texture: { clay_pct: 24, silt_pct: 60, sand_pct: 16 },
      drainage: { available_water_capacity_mm: 180, hydromorphic: false },
    },
    climate: {
      temperatures: { annual_mean_c: 11.3, monthly_mean_c: [4, 5, 8, 10.5, 14, 17.5, 19.5, 19.5, 16, 12, 7.5, 4.5] },
      frost: { last_spring_frost_mm_dd: "04-10", first_autumn_frost_mm_dd: "10-30" },
      precipitation: { annual_mm: 600, monthly_mm: [50, 42, 45, 48, 60, 50, 52, 45, 48, 58, 55, 52] },
      evapotranspiration: { annual_etp_mm: 750, monthly_et0_mm: [10, 20, 45, 72, 100, 120, 132, 112, 70, 36, 18, 10] },
    },
    relief_and_environment: { slope_pct: 1 },
    history: {
      previous_crop: { year: 2024, code_cultu: hist[0], label: null },
      rotation_history: hist.map((code, i) => ({ year: 2024 - i, code_cultu: code, label: "" })),
    },
  };
}

describe("Facteurs d'émission", () => {
  it("additionne fabrication de l'ammonitrate (ADEME) et N2O direct (GIEC 2019)", () => {
    const g = ghgPerKgN();
    expect(g.manufacture).toBe(3.785);
    // 0,010 × 44/28 × 265 = 4,164 kg CO2e/kg N
    expect(g.fieldN2O).toBeCloseTo(4.164, 3);
    expect(g.total).toBeCloseTo(7.949, 3);
  });
});

describe("Maïs irrigué remplacé par du tournesol", () => {
  const r = compareImpact(beauce(), "mais_grain", "tournesol", { irrigable: true, areaHa: 12 });

  it("économise de l'eau d'irrigation (FAO-56)", () => {
    expect(r.water.unit).toBe("m³/ha");
    expect(r.water.perHa!).toBeGreaterThan(200);
    expect(r.water.total).toBeCloseTo(r.water.perHa! * 12, -1);
  });

  it("économise l'écart des doses Agreste 2021 (143,0 − 44,2 kg N/ha)", () => {
    expect(r.nitrogen.perHa).toBeCloseTo(98.8, 1);
    expect(r.nitrogen.total).toBe(Math.round(98.8 * 12));
    expect(r.nitrogen.estimate).toBe(false);
    expect(r.ghgNitrogen.perHa).toBe(Math.round(98.8 * ghgPerKgN().total));
  });

  it("ne change pas la couverture hivernale sans couvert", () => {
    expect(r.winterCover.currentMonths).toBe(0);
    expect(r.winterCover.proposedMonths).toBe(0);
    expect(r.nitrate).toBeNull();
  });

  it("apporte une nouvelle famille après un historique de blé", () => {
    expect(r.diversity.newFamily).toBe(true);
    // Le maïs était lui aussi absent de l'historique : pas de famille en plus par rapport à lui
    expect(r.diversity.perHa).toBe(0);
    const apresMaisBle = compareImpact(beauce(), "ble_tendre", "tournesol");
    expect(apresMaisBle.diversity.perHa).toBe(1);
  });

  it("parle de déficit évité en mm quand la parcelle n'est pas irrigable", () => {
    const sec = compareImpact(beauce(), "mais_grain", "tournesol");
    expect(sec.water.unit).toBe("mm");
    expect(sec.water.total).toBeNull();
    expect(sec.water.perHa!).toBeGreaterThan(0);
    expect(sec.water.label).toMatch(/Déficit hydrique évité/);
  });
});

describe("Blé après pois", () => {
  it("retire 40 kg N/ha à la dose du blé (Terres Inovia)", () => {
    const apresPois = compareImpact(beauce({ prev: "PPR" }), "mais_grain", "ble_tendre");
    const apresBle = compareImpact(beauce(), "mais_grain", "ble_tendre");
    expect(apresPois.nitrogen.proposed.precedentCredit).toBe(IMPACT_REFS.legumeCarryOverN.central);
    expect(apresPois.nitrogen.proposed.netDose).toBeCloseTo(126.2, 1);
    expect(apresPois.nitrogen.perHa! - apresBle.nitrogen.perHa!).toBeCloseTo(40, 5);
    expect(apresPois.nitrogen.explanation).toMatch(/Précédent pois/);
    // Le maïs n'a pas de référence d'arrière-effet : pas de crédit
    expect(apresPois.nitrogen.current!.precedentCredit).toBe(0);
  });

  it("compte l'arrière-effet sur l'année suivante quand on propose un pois à la place d'un blé", () => {
    const r = compareImpact(beauce(), "ble_tendre", "pois", { areaHa: 10 });
    // 166,2 − 1,2 + 40 (céréale suivante)
    expect(r.nitrogen.perHa).toBeCloseTo(205, 1);
    expect(r.ghgNitrogen.perHa!).toBeGreaterThan(1500);
    expect(r.diversity.newFamily).toBe(true);
    // Le blé couvre 5 mois d'octobre à mars, le pois de printemps aucun
    expect(r.winterCover.perHa).toBe(-5);
  });

  it("reprend la dernière culture de l'historique quand la situation actuelle n'est pas donnée", () => {
    const r = compareImpact(beauce({ prev: "PPR" }), null, "ble_tendre");
    expect(r.current).toEqual({ cropId: "pois", label: "Pois protéagineux", inferred: true });
    expect(r.caveats.join()).toMatch(/reconduction/);
  });
});

describe("Couvert de moutarde", () => {
  it("couvre le sol tout l'hiver avant un tournesol et réduit le nitrate", () => {
    const r = compareImpact(beauce(), "mais_grain", "tournesol", { catchCropId: "cc_moutarde" });
    expect(r.winterCover.proposedMonths).toBe(6);
    expect(r.winterCover.perHa).toBe(6);
    expect(r.nitrate!.perHa).toBe(50);
    expect(r.nitrate!.estimate).toBe(false);
    expect(r.ghgCatchCrop!.estimate).toBe(true);
    expect(r.ghgCatchCrop!.total).toBe(10_000);
    expect(r.caveats.join()).toMatch(/n'est pas chiffré/);
  });

  it("est sans effet nitrate après un maïs grain récolté tard", () => {
    const r = compareImpact(beauce({ prev: "MIS" }), null, "tournesol", { catchCropId: "cc_moutarde" });
    expect(r.nitrate!.perHa).toBe(0);
    expect(r.ghgCatchCrop!.perHa).toBe(0);
  });

  it("refuse un couvert inconnu", () => {
    expect(() => compareImpact(beauce(), "mais_grain", "tournesol", { catchCropId: "cc_inconnu" })).toThrow(/Couvert inconnu/);
  });
});

describe("Cas sans référence", () => {
  it("ne chiffre pas l'azote du chanvre", () => {
    const r = compareImpact(beauce(), "ble_tendre", "chanvre");
    expect(r.nitrogen.perHa).toBeNull();
    expect(r.ghgNitrogen.perHa).toBeNull();
  });

  it("signale la lentille comme estimation", () => {
    const r = compareImpact(beauce(), "ble_tendre", "lentille");
    expect(r.nitrogen.estimate).toBe(true);
    expect(r.nitrogen.perHa).toBeCloseTo(166.2 + 40, 1);
  });
});

describe("Synthèse d'exploitation", () => {
  const s = farmImpactSummary([
    { name: "Les Grands Champs", profil: beauce(), areaHa: 12, currentCropId: "mais_grain", proposedCropId: "tournesol", irrigable: true, catchCropId: "cc_moutarde" },
    { name: "Le Bas", profil: beauce({ prev: "PPR" }), areaHa: 8, currentCropId: "mais_grain", proposedCropId: "ble_tendre", irrigable: false },
    { name: "La Chènevière", profil: beauce(), areaHa: 5, currentCropId: "ble_tendre", proposedCropId: "chanvre", irrigable: false },
  ]);

  it("additionne les totaux des parcelles", () => {
    const p = s.parcels.map((x) => x.impact);
    expect(s.totals.areaHa).toBe(25);
    expect(s.totals.irrigationWaterM3).toBe(p[0].water.total);
    expect(s.totals.nitrogenKg).toBe(p[0].nitrogen.total! + p[1].nitrogen.total!);
    expect(s.totals.co2eCatchCropKg).toBe(12_000);
    expect(s.totals.parcelsWithNewFamily).toBeGreaterThanOrEqual(1);
    expect(s.notes.join()).toMatch(/La Chènevière/);
  });

  it("rédige une phrase prête à lire", () => {
    expect(s.sentence).toMatch(/^Sur 3 parcelles \(25 ha\), le plan proposé/);
    expect(s.sentence).toMatch(/m³ d'eau d'irrigation/);
    expect(s.sentence).toMatch(/apports d'engrais azoté de [\d ]+ kg N/);
    expect(s.sentence).toMatch(/couverture hivernale/);
    expect(s.sentence).toMatch(/t CO2e/);
  });
});

describe("Format", () => {
  it("formate à la française", () => {
    expect(formatFr(12345.6, 1)).toBe("12 345,6");
    expect(formatFr(-1500)).toBe("−1 500");
  });
});
