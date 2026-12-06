// Tests unitaires de lib/implantation.
import { describe, expect, it } from "vitest";
import { ASSOCIATIONS, PLANTS } from "../../Recommendation";
import { implantation } from "./implantation";
import { planSpec, type UnifiedRecommendation } from "./plan3d";
import { SOWING } from "./sowing";

const mixte = (id: string): UnifiedRecommendation => {
  const a = ASSOCIATIONS.find((x) => x.id === id)!;
  return {
    kind: "mixte",
    score: 80,
    item: {
      id: a.id,
      name: a.name,
      score: 80,
      estimated_ler: a.estimated_ler,
      species: a.species_ids.map((sid) => ({
        id: sid,
        common_name: PLANTS.find((p) => p.id === sid)?.common_name ?? sid,
        role: a.roles[sid] ?? "",
        individual_score: 80,
      })),
      synergy_breakdown: { niche_complementarity: 0, nitrogen_facilitation: 0, pest_protection: 0, resilience: 0 },
      layout_suggestion: a.layout_suggestion,
      calendar: { sowing_months: [], harvest_months: [] },
      reasons: [],
      warnings: [],
      sources: [],
    },
  };
};

describe("Fiche d'implantation", () => {
  it("a un repère de semis pour chaque espèce du catalogue", () => {
    expect(PLANTS.filter((p) => !SOWING[p.id]).map((p) => p.id)).toEqual([]);
  });

  it("calcule les quantités d'un couvert mellifère semé en mélange", () => {
    const choice = mixte("sarrasin_phacelie_trefle");
    const fiche = implantation(choice, planSpec(choice), true, {}, 30);
    const kg = Object.fromEntries(fiche.rows.map((r) => [r.id, r.kg]));
    // % de la dose pure de l'itinéraire technique (céréale 60–70 %, couvert 25–35 %), sur 30 ha
    expect(kg.sarrasin).toBe(975);
    expect(kg.phacelie).toBe(90);
    expect(kg.trefle_incarnat).toBe(180);
    expect(fiche.totalKg).toBe(1245);
    expect(fiche.couvert).toBe(true);
    expect(fiche.etapes.some((e) => e.includes("un passage"))).toBe(true);
  });

  it("sème en deux passages quand les profondeurs diffèrent", () => {
    const choice = mixte("ble_feverole");
    const fiche = implantation(choice, planSpec(choice), true, {}, 10);
    expect(fiche.etapes.some((e) => e.includes("deux passages"))).toBe(true);
    expect(fiche.etapes.some((e) => e.includes("trieur"))).toBe(true);
  });

  it("reprend la dose sourcée de l'itinéraire technique pour le blé et la féverole", () => {
    const choice = mixte("ble_feverole");
    const fiche = implantation(choice, planSpec(choice), true, {}, 1);
    const dose = Object.fromEntries(fiche.rows.map((r) => [r.id, r.kg]));
    // Blé : 220–250 grains/m² × 60–70 % × PMG 45 g = 60–80 kg/ha, milieu 70 (et non 160 × 65 %)
    expect(dose.ble_tendre).toBe(70);
    // Féverole, sol inconnu : 20–30 grains/m² × 45–55 % × PMG 525 g = 45–85 kg/ha, milieu 65
    expect(dose.feverole).toBe(65);
  });

  it("met chaque espèce à sa dose pure sur ses bandes", () => {
    const choice = mixte("tournesol_soja");
    const fiche = implantation(choice, planSpec(choice), false, { Tournesol: 4, Soja: 6 }, 10);
    const soja = fiche.rows.find((r) => r.id === "soja")!;
    expect(soja.kg).toBe(660);
  });
});

describe("Fenêtre de semis", () => {
  it("retient les mois communs au plus grand nombre d'espèces", () => {
    const choice = mixte("sarrasin_phacelie_trefle");
    // Le moteur fournit l'union des mois : elle ne doit pas masquer la fenêtre commune
    if (choice.kind === "mixte") choice.item.calendar = { sowing_months: [3, 4, 5, 6, 7, 8, 9], harvest_months: [] };
    const fiche = implantation(choice, planSpec(choice), true, {}, 30);
    expect(fiche.fenetreSemis).toEqual([8, 9]);
    expect(fiche.etapes.some((e) => e.startsWith("Sarrasin se sème"))).toBe(true);
  });
});
