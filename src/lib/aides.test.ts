// Tests unitaires de lib/aides.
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
    expect(eco.estimationEur).toBeCloseTo(50 * 110);
  });

  // Règles vérifiées sur les notices telepac 2025 (aides couplées, cultures et précisions)
  it("exclut des aides couplées les cultures en bandes déclarées en inter-rangs", () => {
    const res = computeAides(byId("tournesol_soja"), 10, { terresArablesHa: 100 });
    expect(res.codeTelepac?.code).toBe("CID");
    const graines = res.aides.find((a) => a.id === "couple-graines")!;
    expect(graines.eligibilite).toBe("non");
    expect(graines.estimationEur).toBeUndefined();
  });

  it("n'accorde aucune aide couplée à un couvert mellifère non récolté", () => {
    const res = computeAides(byId("sarrasin_phacelie_trefle"), 10, { terresArablesHa: 100 });
    expect(res.aides.filter((a) => a.id.startsWith("couple-")).every((a) => a.eligibilite === "non")).toBe(true);
    // 3 espèces : pas une jachère mellifère (5 espèces minimum), pas de code JAC proposé
    expect(res.codeTelepac).toBeNull();
  });

  it("demande des légumineuses prépondérantes dans un mélange avec céréale", () => {
    const res = computeAides(byId("seigle_vesce"), 10, { terresArablesHa: 100 });
    expect(res.codeTelepac?.code).toBe("CPL");
    const f = res.aides.find((a) => a.id === "couple-fourrageres")!;
    expect(f.eligibilite).toBe("non");
    expect(f.conditions.join(" ")).toMatch(/5 UGB/);
  });

  it("utilise les montants définitifs 2025 des aides couplées", () => {
    const g = computeAides(byId("orge_pois"), 10, { terresArablesHa: 100 }).aides.find((a) => a.id === "couple-graines")!;
    expect(g.estimationEur).toBeCloseTo(10 * 138.04);
  });

  it("classe un mélange avec graminée sans légumineuses prépondérantes en prairie temporaire (PTR)", () => {
    const res = computeAides(byId("ray_grass_trefle_violet"), 10, { terresArablesHa: 100 });
    expect(res.codeTelepac?.code).toBe("PTR");
    expect(res.ecoRegime.categorie).toBe("Prairies temporaires et jachères");
    expect(res.aides.find((a) => a.id === "couple-fourrageres")?.eligibilite).toBe("non");
  });

  it("propose MPC précision 001 pour légumineuses à graines et céréales", () => {
    const res = computeAides(byId("orge_pois"), 10, { terresArablesHa: 100 });
    expect(res.codeTelepac?.libelle).toMatch(/001/);
  });

  it("n'accorde jamais plus d'une aide couplée sur la même surface", () => {
    for (const a of ASSOCIATIONS) {
      const res = computeAides(byId(a.id), 10, { terresArablesHa: 100 });
      expect(res.aides.filter((x) => x.id.startsWith("couple-") && x.eligibilite !== "non").length).toBeLessThanOrEqual(1);
    }
  });
});

describe("Aides : indépendantes de la taille de la parcelle", () => {
  it.each(ASSOCIATIONS.map((a) => [a.id] as const))("même code telepac à 0,05 ha et à 50 ha pour %s", (id) => {
    const petit = computeAides(byId(id), 0.05, { terresArablesHa: 100 });
    const grand = computeAides(byId(id), 50, { terresArablesHa: 100 });
    expect(petit.codeTelepac?.code ?? null).toBe(grand.codeTelepac?.code ?? null);
  });
});
