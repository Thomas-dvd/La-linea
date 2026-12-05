import { describe, expect, it } from "vitest";
import { CROP_BY_ID, CROPS } from "../crops";
import { defaultAssumptions, type ParcelContext } from "../economics";
import { BCAE7_CATEGORIE_PAR_CULTURE, ECO_CATEGORIE_PAR_CULTURE } from "../pac";
import { DEFAULT_CONSTRAINTS, DEFAULT_CROP_IDS, parcelOptions } from "../optimizer";
import { CALENDAR, ECOCROP, FAO56_KC } from "./faoData";
import { evaluateCrop, normalizeProfile, recommendCrops, waterBalance, type ParcelProfile } from "./index";

/**
 * Fusion des moteurs de recommandation de Medhi (Programme 2) et de Thomas (branche Recommendation) :
 * profil de sol commun, catalogue élargi, délais de retour et filières de niche.
 */
function profile(over: Partial<{ clay: number; sand: number; awc: number | null; hydro: boolean; rain: number; hist: [number, string][] }> = {}): ParcelProfile {
  const rain = over.rain ?? 650;
  const hist = over.hist ?? [];
  return {
    parcel: { id_parc: "t", lat: 48.2, lon: 1.7 },
    soil: {
      ph: 6.8,
      texture: { clay_pct: over.clay ?? 24, silt_pct: 60, sand_pct: over.sand ?? 16 },
      drainage: { available_water_capacity_mm: over.awc === undefined ? 75 : over.awc, hydromorphic: over.hydro ?? false },
    },
    climate: {
      temperatures: { annual_mean_c: 11.3, monthly_mean_c: [4, 5, 8, 10.5, 14, 17.5, 19.5, 19.5, 16, 12, 7.5, 4.5] },
      frost: { last_spring_frost_mm_dd: "04-10", first_autumn_frost_mm_dd: "10-30" },
      precipitation: { annual_mm: rain, monthly_mm: Array(12).fill(rain / 12) },
      evapotranspiration: { annual_etp_mm: 750, monthly_et0_mm: [10, 20, 45, 72, 100, 120, 132, 112, 70, 36, 18, 10] },
    },
    relief_and_environment: { slope_pct: 1 },
    history: {
      previous_crop: { year: hist[0]?.[0] ?? null, code_cultu: hist[0]?.[1] ?? null, label: null },
      rotation_history: hist.map(([year, code_cultu]) => ({ year, code_cultu, label: "" })),
    },
  };
}

describe("profil de sol commun", () => {
  it("remplace une réserve utile calculée sur l'horizon de surface par l'estimation sur 1 m", () => {
    const p = profile({ awc: 75 });
    const n = normalizeProfile(p);
    expect(n.soil.drainage!.available_water_capacity_mm).toBeGreaterThanOrEqual(150);
    expect(p.soil.drainage!.available_water_capacity_mm).toBe(75); // profil d'origine intact
    expect(normalizeProfile(n)).toBe(n);
  });

  it("garde une réserve utile plausible fournie par le Programme 1", () => {
    expect(normalizeProfile(profile({ awc: 160 })).soil.drainage!.available_water_capacity_mm).toBe(160);
    expect(normalizeProfile(profile({ awc: null })).soil.drainage!.available_water_capacity_mm).toBe(190);
  });

  it("n'appelle pas hydromorphe une argile sous climat sec (Limagne)", () => {
    const limagne = normalizeProfile(profile({ clay: 40.1, sand: 28, hydro: true, rain: 688 }));
    expect(limagne.soil.drainage!.hydromorphic).toBe(false);
    expect(normalizeProfile(profile({ clay: 42, sand: 20, rain: 950 })).soil.drainage!.hydromorphic).toBe(true);
  });

  it("le bilan hydrique profite de la réserve corrigée : moins d'irrigation pour le maïs", () => {
    const corrected = waterBalance(profile({ awc: 75 }), "mais_grain")!;
    expect(corrected.soilReserveMm).toBeGreaterThan(75 / 2);
  });
});

describe("catalogue élargi (espèces du catalogue de Thomas)", () => {
  const added = ["avoine", "seigle", "epeautre", "lin", "sarrasin", "lupin", "prairie_temporaire"];

  it("chaque nouvelle culture a sa fiche EcoCrop, son Kc FAO-56, son calendrier et ses catégories PAC", () => {
    for (const id of added) {
      expect(CROP_BY_ID[id], id).toBeDefined();
      expect(ECOCROP[id], id).toBeDefined();
      expect(FAO56_KC[id], id).toBeDefined();
      expect(CALENDAR[id], id).toBeDefined();
      expect(ECO_CATEGORIE_PAR_CULTURE[id], id).toBeDefined();
      expect(BCAE7_CATEGORIE_PAR_CULTURE[id], id).toBeDefined();
    }
  });

  it("aucun code RPG n'est revendiqué par deux cultures", () => {
    const seen = new Map<string, string>();
    for (const c of CROPS) for (const code of c.rpgCodes) {
      expect(seen.get(code), `${code} : ${c.id} et ${seen.get(code)}`).toBeUndefined();
      seen.set(code, c.id);
    }
  });

  it("évalue la prairie temporaire avec un bilan hydrique et la reconnaît dans l'historique", () => {
    const r = evaluateCrop(profile({ awc: 180, rain: 900 }), "prairie_temporaire")!;
    expect(r.water).not.toBeNull();
    expect(r.ecocrop!.factors.length).toBeGreaterThan(3);
    expect(r.score).toBeGreaterThan(40);
  });

  it("le lupin est déconseillé en sol calcaire (calcifuge)", () => {
    const p = profile();
    p.soil.ph = 8.2;
    expect(evaluateCrop(p, "lupin")!.score).toBe(0);
  });
});

describe("rotation : délais de retour", () => {
  it("pénalise un colza revenu au bout de 2 ans (4 ans conseillés)", () => {
    const r = evaluateCrop(profile({ awc: 180, hist: [[2024, "BTH"], [2023, "CZH"]] }), "colza")!;
    expect(r.rotation.factor).toBeLessThan(0.75);
    expect(r.rotation.notes.join()).toMatch(/Retour après 2 ans/);
  });

  it("ne pénalise pas un colza revenu au bout de 4 ans", () => {
    const r = evaluateCrop(profile({ awc: 180, hist: [[2024, "BTH"], [2023, "ORH"], [2022, "BTH"], [2021, "CZH"]] }), "colza")!;
    expect(r.rotation.notes.join()).not.toMatch(/Retour/);
  });

  it("valorise le blé derrière une tête de rotation (colza)", () => {
    const r = evaluateCrop(profile({ awc: 180, hist: [[2024, "CZH"]] }), "ble_tendre")!;
    expect(r.rotation.factor).toBeGreaterThan(1);
    expect(r.rotation.notes.join()).toMatch(/tête de rotation/);
  });
});

describe("filières de niche", () => {
  it("note une culture sous contrat un cran en dessous et le dit", () => {
    const r = evaluateCrop(profile({ awc: 180 }), "lentille")!;
    expect(r.actions.join()).toMatch(/débouché/);
    const all = recommendCrops(profile({ awc: 180 }), { limit: 100 });
    expect(all.find((x) => x.cropId === "lentille")!.score).toBeLessThanOrEqual(85);
  });

  it("l'optimiseur ne propose une filière de niche que si la parcelle la porte ou si l'exploitant la coche", () => {
    const suit = Object.fromEntries(CROPS.map((c) => [c.id, { cropId: c.id, score: 90, yieldFactor: 1, irrigationNeeded: false, factors: [], blockers: [] }]));
    const ctx = { parcelId: "p", name: "p", areaHa: 10, irrigable: false, suitability: suit } as unknown as ParcelContext;
    const a = defaultAssumptions();
    const ids = (c: ParcelContext, allowed: string[] = []) => parcelOptions(c, a, { ...DEFAULT_CONSTRAINTS, allowedCropIds: allowed }).map((o) => o.cropId);
    expect(ids(ctx)).not.toContain("epeautre");
    expect(ids(ctx)).toContain("ble_tendre");
    expect(ids({ ...ctx, currentCropId: "epeautre" })).toContain("epeautre");
    expect(ids(ctx, ["epeautre", "ble_tendre"])).toContain("epeautre");
    expect(DEFAULT_CROP_IDS).not.toContain("lentille");
    expect(DEFAULT_CROP_IDS).toContain("prairie_temporaire");
  });
});
