// Tests unitaires de lib/plan3d.
import { describe, expect, it } from "vitest";
import type { Polygon } from "geojson";
import { ASSOCIATIONS, PLANTS, type AssociationRecommendation } from "../../Recommendation";
import { buildPlan, planSpec, type UnifiedRecommendation } from "./plan3d";
import { areaHa } from "./geo";

// Parcelle rectangulaire d'environ 300 m × 200 m en Beauce
const PARCEL: Polygon = {
  type: "Polygon",
  coordinates: [[[1.47, 47.93], [1.474, 47.93], [1.474, 47.9318], [1.47, 47.9318], [1.47, 47.93]]],
};

const asRecommendation = (a: (typeof ASSOCIATIONS)[number]): UnifiedRecommendation => ({
  kind: "mixte",
  score: 80,
  item: {
    id: a.id,
    name: a.name,
    score: 80,
    estimated_ler: a.estimated_ler,
    species: a.species_ids.map((id) => ({
      id,
      common_name: PLANTS.find((p) => p.id === id)?.common_name ?? id,
      role: a.roles[id] ?? "",
      individual_score: 80,
    })),
    synergy_breakdown: { niche_complementarity: 0, nitrogen_facilitation: 0, pest_protection: 0, resilience: 0 },
    layout_suggestion: a.layout_suggestion,
    calendar: { sowing_months: [], harvest_months: [] },
    reasons: [],
    warnings: [],
    sources: [],
  } satisfies AssociationRecommendation,
});

describe("Plan 3D sur la parcelle", () => {
  it("couvre tout le polygone pour une culture simple", () => {
    const plant = PLANTS[0];
    const plan = buildPlan(
      PARCEL,
      planSpec({
        kind: "simple",
        score: 90,
        item: {
          id: plant.id,
          common_name: plant.common_name,
          scientific_name: plant.scientific_name,
          botanical_family: plant.botanical_family,
          category: plant.category,
          score: 90,
          subscores: { soil: 90, climate: 90, relief: 90, rotation: 90 },
          warnings: [],
        },
      }),
      {},
      0,
    );
    expect(plan.features).toHaveLength(1);
    expect(plan.features[0].geometry).toEqual(PARCEL);
    expect(plan.features[0].properties.heightM).toBeCloseTo(plant.height_cm / 100);
  });

  it.each(ASSOCIATIONS.map((a) => [a.id, a] as const))("couvre toute la parcelle pour l'association %s", (_id, a) => {
    const plan = buildPlan(PARCEL, planSpec(asRecommendation(a)), {}, 30);
    expect(plan.features.length).toBeGreaterThan(0);
    const covered = plan.features.reduce((s, f) => s + areaHa(f.geometry), 0);
    expect(covered).toBeCloseTo(areaHa(PARCEL), 1);
  });

  it("découpe en bandes alternées les associations en bandes", () => {
    const a = ASSOCIATIONS.find((x) => x.id === "tournesol_soja")!;
    const spec = planSpec(asRecommendation(a));
    expect(spec.layout).toBe("bandes");
    const plan = buildPlan(PARCEL, spec, {}, 0);
    const names = new Set(plan.features.map((f) => f.properties.name));
    expect(names.size).toBe(2);
  });
});
