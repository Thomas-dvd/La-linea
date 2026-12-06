// Tests unitaires de lib/aides.
import { describe, expect, it } from "vitest";
import { ASSOCIATIONS, PLANTS, type AssociationRecommendation } from "../../Recommendation";
import {
  computeAides,
  ECO_2024,
  ECO_2025,
  ECO_2026,
  pointsAutresCultures,
  pointsCereales,
  pointsLegumineuses,
  pointsPrairies,
  POINTS_NIVEAU_BASE,
  POINTS_NIVEAU_SUPERIEUR,
} from "./aides";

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

// Barème de la voie des pratiques : instruction DGPE/SDPAC/2026-438, p. 7-8
describe("Écorégime : barème des points sur les terres arables", () => {
  it("légumineuses : 2 points dès 5 % des terres arables ou plus de 5 ha, 3 points dès 10 %", () => {
    expect(pointsLegumineuses(0.049, 1)).toBe(0);
    expect(pointsLegumineuses(0.05, 1)).toBe(2);
    expect(pointsLegumineuses(0.099, 1)).toBe(2);
    expect(pointsLegumineuses(0.1, 1)).toBe(3);
    // Moins de 5 % mais plus de 5 ha : 2 points
    expect(pointsLegumineuses(0.03, 6)).toBe(2);
    expect(pointsLegumineuses(0.03, 5)).toBe(0);
  });

  it("prairies temporaires et jachères IAE : 2 points dès 5 %, 3 dès 30 %, 4 dès 50 %", () => {
    expect(pointsPrairies(0.04)).toBe(0);
    expect(pointsPrairies(0.05)).toBe(2);
    expect(pointsPrairies(0.3)).toBe(3);
    expect(pointsPrairies(0.5)).toBe(4);
  });

  it("autres cultures : 1 à 5 points aux paliers 5, 10, 25, 50 et 75 %", () => {
    expect([0.04, 0.05, 0.1, 0.25, 0.5, 0.75].map(pointsAutresCultures)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("céréales : 1 point dès 10 %", () => {
    expect(pointsCereales(0.09)).toBe(0);
    expect(pointsCereales(0.1)).toBe(1);
  });

  it("4 points pour le niveau de base, 5 pour le niveau supérieur", () => {
    expect(POINTS_NIVEAU_BASE).toBe(4);
    expect(POINTS_NIVEAU_SUPERIEUR).toBe(5);
  });

  it("reprend les montants publiés par arrêté pour 2024, 2025 et 2026", () => {
    expect(ECO_2024).toEqual({ base: 48.35, sup: 66.17, bio: 96.17 });
    expect(ECO_2025).toEqual({ base: 46.34, sup: 63.39, bio: 101.67 });
    expect(ECO_2026).toEqual({ base: 46.34, sup: 63.39, bio: 110 });
  });
});

describe("Écorégime : surface de toute l'exploitation", () => {
  it("sans surface d'exploitation, présente les points comme une hypothèse", () => {
    const res = computeAides(byId("orge_pois"), 10);
    expect(res.ecoRegime.surfaceConnue).toBe(false);
    const eco = res.aides.find((a) => a.id === "ecoregime")!;
    expect(eco.pourquoi).toMatch(/si cette parcelle était toute votre surface/i);
    expect(eco.pourquoi).toMatch(/il en faut 4 pour le niveau de base, 5 pour le niveau supérieur/);
    expect(eco.estimationLabel).toMatch(/si cette parcelle était toute votre surface/);
    expect(eco.eligibilite).toBe("possible");
  });

  it("avec la surface de l'exploitation, calcule la part réelle des terres arables", () => {
    const res = computeAides(byId("orge_pois"), 10, { terresArablesHa: 200 });
    expect(res.ecoRegime.surfaceConnue).toBe(true);
    expect(res.ecoRegime.partTerresArables).toBeCloseTo(0.05);
    expect(res.ecoRegime.points).toBe(2);
    expect(res.aides.find((a) => a.id === "ecoregime")!.pourquoi).not.toMatch(/si cette parcelle/i);
  });

  it("accepte une surface confirmée égale à la parcelle", () => {
    const res = computeAides(byId("orge_pois"), 10, { terresArablesHa: 10, surfaceExploitationConnue: true });
    expect(res.ecoRegime.surfaceConnue).toBe(true);
  });

  it("marque les montants comme indicatifs avec leur année", () => {
    const res = computeAides(byId("orge_pois"), 10, { terresArablesHa: 100 });
    for (const a of res.aides.filter((x) => x.montant)) {
      expect(a.montant).toMatch(/indicatif/);
      expect(a.montant).toMatch(/202[456]/);
    }
  });
});
