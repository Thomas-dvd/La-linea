import { describe, expect, it } from "vitest";
import { PLANTS, recommendCrops, scorePlant } from "./index";
import { summerThermalBalance } from "./suitability";
import { PROFILE_NORD_PEVELE, PROFILE_SUD_OUEST_TOULOUSE } from "./fixtures.nord-sud";

const plant = (id: string) => PLANTS.find((p) => p.id === id)!;

describe("cultures d'été : somme de températures, maturité et eau", () => {
  it("ne place pas tournesol + soja dans le top 3 d'une parcelle type Nord (Pévèle)", () => {
    for (const irrigated of [false, true]) {
      const top3 = recommendCrops(PROFILE_NORD_PEVELE, "rendement", { irrigated }).top_associations.slice(0, 3);
      expect(top3.map((a) => a.id)).not.toContain("tournesol_soja");
      expect(top3.map((a) => a.id)).not.toContain("sorgho_soja");
    }
  });

  it("signale que le tournesol ne mûrit pas sûrement en année moyenne dans le Nord", () => {
    const tb = summerThermalBalance(plant("tournesol"), PROFILE_NORD_PEVELE)!;
    expect(tb.available_gdd).toBeLessThan(tb.need.need_ref);
    const s = scorePlant(plant("tournesol"), PROFILE_NORD_PEVELE);
    expect(s.score).toBeLessThanOrEqual(55);
    expect(s.warnings.some((w) => w.includes("°C·j"))).toBe(true);
  });

  it("garde céréales d'hiver et légumineuses en tête dans le Nord", () => {
    const top3 = recommendCrops(PROFILE_NORD_PEVELE).top_associations.slice(0, 3);
    for (const a of top3) {
      expect(a.species.map((s) => plant(s.id).season)).not.toContain("ete");
      expect(a.species.some((s) => plant(s.id).nitrogen_fixer)).toBe(true);
    }
  });

  it("propose toujours tournesol + soja dans le Sud-Ouest (Toulouse)", () => {
    const tb = summerThermalBalance(plant("tournesol"), PROFILE_SUD_OUEST_TOULOUSE)!;
    expect(tb.available_gdd).toBeGreaterThanOrEqual(tb.need.need_ref);
    const dry = recommendCrops(PROFILE_SUD_OUEST_TOULOUSE);
    expect(dry.top_associations.map((a) => a.id)).toContain("tournesol_soja");
    const irrigated = recommendCrops(PROFILE_SUD_OUEST_TOULOUSE, "rendement", { irrigated: true });
    const ts = irrigated.top_associations.find((a) => a.id === "tournesol_soja");
    expect(ts).toBeDefined();
    expect(ts!.warnings.join(" ")).not.toMatch(/°C·j/);
  });

  it("laisse mûrir un soja 000 dans le Nord (Terres Inovia : groupes 000 et 00 en Picardie et Normandie)", () => {
    const tb = summerThermalBalance(plant("soja"), PROFILE_NORD_PEVELE)!;
    expect(tb.need.base_c).toBe(6);
    expect(tb.available_gdd).toBeGreaterThanOrEqual(tb.need.need_ref);
    expect(scorePlant(plant("soja"), PROFILE_NORD_PEVELE).warnings.join(" ")).not.toMatch(/°C·j/);
  });

  it("ne réserve pas le tournesol à l'irrigation dans le Sud-Ouest (culture conduite en sec)", () => {
    const s = scorePlant(plant("tournesol"), PROFILE_SUD_OUEST_TOULOUSE);
    expect(s.warnings.some((w) => w.startsWith("Possible seulement avec irrigation"))).toBe(false);
    expect(s.score).toBeGreaterThan(45);
  });

  it("annonce « possible seulement avec irrigation » quand plus de la moitié du rendement est perdue", () => {
    // Toulouse sur un sol à faible réserve utile (60 mm/m, soit 100 mm sur les 1,7 m de racines du maïs,
    // FAO-56 Tableau 22) : rétention FAO-33 sous 50 %
    const dry = structuredClone(PROFILE_SUD_OUEST_TOULOUSE);
    dry.soil.drainage.available_water_capacity_mm = 60;
    const s = scorePlant(plant("mais"), dry);
    expect(s.water_balance!.yield_retention_pct).toBeLessThan(50);
    expect(s.warnings.some((w) => w.startsWith("Possible seulement avec irrigation"))).toBe(true);
    expect(s.score).toBeLessThanOrEqual(s.water_balance!.yield_retention_pct);
    const irrigated = scorePlant(plant("mais"), dry, { irrigated: true });
    expect(irrigated.warnings.some((w) => w.startsWith("Possible seulement avec irrigation"))).toBe(false);
  });
});
