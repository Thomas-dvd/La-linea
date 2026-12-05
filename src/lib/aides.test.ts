import { describe, expect, it } from "vitest";
import { ASSOCIATIONS, PLANTS, type AssociationRecommendation } from "../../Recommendation";
import { computeAides } from "./aides";

const asRecommendation = (a: (typeof ASSOCIATIONS)[number]): AssociationRecommendation => ({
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
});

const byId = (id: string) => asRecommendation(ASSOCIATIONS.find((a) => a.id === id)!);

describe("Aides pour la culture mixte", () => {
  it.each(ASSOCIATIONS.map((a) => [a.id] as const))("donne un résultat complet pour %s", (id) => {
    const res = computeAides(byId(id), 10, { terresArablesHa: 100 });
    expect(res.aides.length).toBeGreaterThanOrEqual(5);
    expect(res.aides.every((x) => x.source.url.startsWith("https://"))).toBe(true);
    expect(res.demarches.length).toBeGreaterThan(0);
  });

  it("propose le code MPC et l'aide couplée pour un mélange céréale et protéagineux", () => {
    const res = computeAides(byId("orge_pois"), 10, { terresArablesHa: 100 });
    expect(res.codeTelepac?.code).toBe("MPC");
    expect(res.aides.some((a) => a.id === "couple-graines")).toBe(true);
    // 10 % des terres arables en légumineuses : 3 points
    expect(res.ecoRegime.points).toBe(3);
  });

  it("applique les seuils de l'écorégime selon la part des terres arables", () => {
    expect(computeAides(byId("orge_pois"), 3, { terresArablesHa: 100 }).ecoRegime.points).toBe(0);
    expect(computeAides(byId("orge_pois"), 6, { terresArablesHa: 100 }).ecoRegime.points).toBe(2);
  });

  it("utilise le montant bio quand l'exploitation est en bio", () => {
    const eco = computeAides(byId("orge_pois"), 10, { terresArablesHa: 50, bio: true }).aides.find((a) => a.id === "ecoregime")!;
    expect(eco.eligibilite).toBe("oui");
    expect(eco.estimationEur).toBeCloseTo(50 * 93.39);
  });
});
