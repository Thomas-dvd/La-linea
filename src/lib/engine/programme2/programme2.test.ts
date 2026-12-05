import { describe, expect, it } from "vitest";
import { evaluateCrop, recommendCatchCrops, recommendCrops, waterBalance, type ParcelProfile } from "./index";
import { parseProfiles, programme2Summary, runTool } from "./assistantTools";

/** Parcelle type de plateau limoneux (Beauce) : valeurs climatiques normales arrondies. */
function beauce(over: Partial<{ ph: number; clay: number; sand: number; prev: string }> = {}): ParcelProfile {
  return {
    parcel: { id_parc: "test", lat: 48.2, lon: 1.7, surface_ha: 10 },
    soil: {
      ph: over.ph ?? 7.2,
      texture: { clay_pct: over.clay ?? 24, silt_pct: 60, sand_pct: over.sand ?? 16 },
      drainage: { available_water_capacity_mm: 180, hydromorphic: false },
    },
    climate: {
      temperatures: { annual_mean_c: 11.3, monthly_mean_c: [4, 5, 8, 10.5, 14, 17.5, 19.5, 19.5, 16, 12, 7.5, 4.5] },
      frost: { last_spring_frost_mm_dd: "04-10", first_autumn_frost_mm_dd: "10-30" },
      precipitation: { annual_mm: 600, monthly_mm: [50, 42, 45, 48, 60, 50, 52, 45, 48, 58, 55, 52] },
      evapotranspiration: { annual_etp_mm: 750, monthly_et0_mm: [10, 20, 45, 72, 100, 120, 132, 112, 70, 36, 18, 10] },
    },
    relief_and_environment: { slope_pct: 1 },
    history: { previous_crop: { year: 2024, code_cultu: over.prev ?? "BTH", label: null }, rotation_history: [{ year: 2024, code_cultu: over.prev ?? "BTH", label: "" }] },
  };
}

describe("Programme 2", () => {
  it("calcule un besoin d'irrigation FAO-56 plus fort pour le maïs que pour le blé", () => {
    const mais = waterBalance(beauce(), "mais_grain")!;
    const ble = waterBalance(beauce(), "ble_tendre")!;
    expect(mais.irrigationMm).toBeGreaterThan(100);
    expect(mais.irrigationMm).toBeGreaterThan(ble.irrigationMm);
    expect(["juil.", "août"]).toContain(mais.peakMonth);
  });

  it("note le blé tendre adapté à un limon de Beauce", () => {
    const r = evaluateCrop(beauce({ ph: 6.5 }), "ble_tendre")!;
    expect(r.ecocrop!.factors.find((f) => f.id === "ph")!.score).toBe(1);
    expect(r.rotation.notes.join()).toMatch(/Monoculture|Même culture/);
  });

  it("propose un chaulage sur sol acide", () => {
    const r = evaluateCrop(beauce({ ph: 5.2 }), "luzerne")!;
    expect(r.ecocrop!.factors.find((f) => f.id === "ph")!.score).toBeLessThan(0.5);
    expect(r.actions.join()).toMatch(/Chauler/);
  });

  it("valorise le précédent légumineuse et pénalise le retour du pois", () => {
    const apresPois = evaluateCrop(beauce({ prev: "PPR" }), "ble_tendre")!;
    expect(apresPois.rotation.notes.join()).toMatch(/légumineuse/);
    const pois = evaluateCrop(beauce({ prev: "PPR" }), "pois")!;
    expect(pois.rotation.factor).toBeLessThan(1);
  });

  it("classe les cultures et exclut les crucifères avant colza", () => {
    const list = recommendCrops(beauce(), { limit: 5 });
    expect(list).toHaveLength(5);
    expect(list[0].score).toBeGreaterThanOrEqual(list[4].score);
    const cc = recommendCatchCrops(beauce(), "colza");
    expect(cc.find((c) => c.id === "cc_moutarde")!.score).toBeLessThan(cc[0].score);
  });
});

describe("Outils de l'assistant", () => {
  const entries = [
    { id: "a", nom: "Les Grands Champs", irrigable: false, profil: beauce() },
    { id: "b", nom: "Le Bas", irrigable: true, profil: beauce({ ph: 5.4 }) },
  ];

  it("filtre les profils invalides venus du navigateur", () => {
    expect(parseProfiles([...entries, { nom: "x" }, null, "y"])).toHaveLength(2);
    expect(parseProfiles("nope")).toEqual([]);
  });

  it("classe les cultures d'une parcelle désignée par son nom", () => {
    const r = runTool("classer_cultures", { parcelle: "grands champs", nombre: 3 }, entries) as { parcelle: string; cultures: unknown[] };
    expect(r.parcelle).toBe("Les Grands Champs");
    expect(r.cultures).toHaveLength(3);
  });

  it("demande de préciser la parcelle quand il y en a plusieurs", () => {
    const r = runTool("evaluer_culture", { culture: "mais_grain" }, entries) as { erreur: string };
    expect(r.erreur).toMatch(/Préciser/);
  });

  it("compare une culture entre parcelles et produit une synthèse", () => {
    const r = runTool("comparer_parcelles", { culture: "mais_grain" }, entries) as { parcelle: string }[];
    expect(r).toHaveLength(2);
    expect(programme2Summary(entries)[0].meilleures_cultures).toHaveLength(3);
  });
});

describe("ET0 mensuelle reconstituée", () => {
  it("reste proche de l'ET0 mensuelle réelle quand seul le total annuel est fourni", () => {
    const full = beauce();
    const annualOnly = beauce();
    annualOnly.climate.evapotranspiration = { annual_etp_mm: 750 };
    const a = waterBalance(full, "mais_grain")!.irrigationMm;
    const b = waterBalance(annualOnly, "mais_grain")!.irrigationMm;
    expect(Math.abs(a - b)).toBeLessThan(40);
  });
});
