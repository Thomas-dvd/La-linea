import { describe, expect, it } from "vitest";
import type { SiteDiagnostic } from "../../types";
import { CROPS } from "../crops";
import { defaultAssumptions, type ParcelContext } from "../economics";
import { DEFAULT_CONSTRAINTS } from "../optimizer";
import { assessCrop } from "../suitability";
import { compactContext, parseSimulation, simulatePlan } from "./simulation";
import { parseProfiles, runTool } from "./assistantTools";
import { profileFromDiagnostic } from "./profile";

const diag: SiteDiagnostic = {
  soil: { ph: 7.4, clayPct: 24, sandPct: 16, siltPct: 60, socGkg: 11, nitrogenGkg: 1.1, bulkDensity: 1.4, textureClass: "Limon", source: "test" },
  climate: {
    years: 10, periodLabel: "2015–2024", annualRainMm: 620, growingRainMm: 300, annualEt0Mm: 780, summerDeficitMm: 280,
    meanTempC: 11.5, gddWinterCrops: 2100, gddSummerCrops: 1700, frostDaysPerYear: 40, lastSpringFrostDoy: 100,
    firstAutumnFrostDoy: 300, heatDaysPerYear: 8, heavyRainDaysPerYear: 2, sunshineHoursPerYear: 1800, rainVariability: 0.25,
    monthly: [4, 5, 8, 10.5, 14, 17.5, 19.5, 19.5, 16, 12, 7.5, 4.5].map((t, i) => ({
      month: i + 1, tMean: t, rainMm: [50, 42, 45, 48, 60, 50, 52, 45, 48, 58, 55, 52][i], et0Mm: [10, 20, 45, 72, 100, 120, 132, 112, 70, 36, 18, 10][i],
    })),
    source: "test",
  },
  relief: { elevationM: 140, slopePct: 1, aspectDeg: 180, aspectLabel: "Sud", source: "test" },
  errors: [], fetchedAt: "",
};

const ctx = (id: string, area: number, cur: string): ParcelContext => ({
  parcelId: id, name: id, areaHa: area, irrigable: false, previousCropId: cur, currentCropId: cur,
  suitability: Object.fromEntries(CROPS.map((c) => [c.id, assessCrop(c, diag, false)])),
});

/** Ce que le navigateur envoie, passé par JSON comme en production. */
function payload() {
  const contexts = [compactContext(ctx("Grands Champs", 30, "ble_tendre"), "colza"), compactContext(ctx("La Mare", 20, "ble_tendre"), "orge_hiver"), compactContext(ctx("Le Bois", 10, "colza"), "ble_tendre")];
  return JSON.parse(JSON.stringify({ contextes: contexts, hypotheses: defaultAssumptions(), contraintes: DEFAULT_CONSTRAINTS }));
}

describe("simulation d'assolement pour le copilote", () => {
  it("valide les données du navigateur et rejette le reste", () => {
    expect(parseSimulation(null)).toBeNull();
    expect(parseSimulation({ contextes: [{ parcelId: "x" }] })).toBeNull();
    const sim = parseSimulation(payload())!;
    expect(sim.contexts).toHaveLength(3);
    expect(sim.contexts[0].actualPreviousCropId).toBe("colza");
    const evil = payload();
    evil.hypotheses.crops.ble_tendre.pricePerT = 1e12;
    evil.contextes[0].suitability.inconnue = { score: 99, yieldFactor: 1, blockers: [] };
    const s2 = parseSimulation(evil)!;
    expect(s2.assumptions.crops.ble_tendre.pricePerT).toBe(defaultAssumptions().crops.ble_tendre.pricePerT);
    expect(s2.contexts[0].suitability.inconnue).toBeUndefined();
  });

  it("produit un plan comparé à l'assolement actuel", () => {
    const r = simulatePlan(parseSimulation(payload())!, { objectif: "marge" });
    expect(r.admissible).toBe(true);
    expect(r.plan_propose!.parcelles).toHaveLength(3);
    expect(r.assolement_actuel!.parts_pct["Blé tendre d'hiver"] ?? Object.values(r.assolement_actuel!.parts_pct)[0]).toBeGreaterThan(0);
    expect(r.ecart_vs_actuel).not.toBeNull();
    expect(r.plan_propose!.stress_tests.length).toBeGreaterThan(2);
  });

  it("applique les variantes demandées : culture imposée, culture exclue, prix", () => {
    const sim = parseSimulation(payload())!;
    const r = simulatePlan(sim, { imposer: [{ parcelle: "la mare", culture: "tournesol" }], cultures_exclues: ["mais_grain"], prix: { ble_tendre: 0.8 } });
    const mare = r.plan_propose!.parcelles.find((p) => p.parcelle === "La Mare")!;
    expect(mare.culture_id).toBe("tournesol");
    expect(r.plan_propose!.parcelles.some((p) => p.culture_id === "mais_grain")).toBe(false);
    const base = simulatePlan(sim, {});
    expect(r.assolement_actuel!.marge_totale_eur).toBeLessThan(base.assolement_actuel!.marge_totale_eur);
  });

  it("signale les demandes ignorées au lieu de les inventer", () => {
    const r = simulatePlan(parseSimulation(payload())!, { imposer: [{ parcelle: "Inexistante", culture: "colza" }], prix: { truffe: 2 } });
    expect(r.remarques.join()).toMatch(/Ignoré/);
  });

  it("outils du copilote : simulation, bilan et parcelle ouverte sur la carte", () => {
    const sim = parseSimulation(payload());
    const profiles = parseProfiles([
      { id: "a", nom: "Grands Champs", irrigable: false, profil: profileFromDiagnostic(diag, undefined, [{ year: 2025, code: "BTH" }]) },
      { id: "carte:1", nom: "Parcelle 123", irrigable: false, ouverte: true, horsExploitation: true, profil: profileFromDiagnostic(diag, undefined, [{ year: 2023, code: "MIS" }]) },
    ]);
    const s = runTool("simuler_assolement", { objectif: "resilience" }, profiles, sim) as { objectif: string };
    expect(s.objectif).toBe("resilience");
    expect(runTool("simuler_assolement", {}, profiles, null)).toHaveProperty("erreur");
    const b = runTool("bilan_exploitation", {}, profiles, sim) as { parcelles: { parcelle: string; culture_en_place: string | null }[]; assolement: unknown };
    expect(b.parcelles.map((p) => p.parcelle)).toEqual(["Grands Champs"]);
    expect(b.parcelles[0].culture_en_place).toBeTruthy();
    expect(b.assolement).toHaveProperty("ecart_vs_actuel");
    // Sans parcelle précisée, l'outil porte sur la parcelle ouverte à l'écran
    const c = runTool("classer_cultures", {}, profiles) as { parcelle: string };
    expect(c.parcelle).toBe("Parcelle 123");
  });
});

describe("outil verifier_pac", () => {
  it("vérifie l'assolement actuel et le plan proposé", () => {
    const sim = parseSimulation(payload());
    const actuel = runTool("verifier_pac", { plan: "actuel" }, [], sim) as { regles: { id: string; statut: string }[]; eco_regime: { niveau: string } };
    expect(actuel.regles.some((r) => r.id.startsWith("bcae7"))).toBe(true);
    expect(["aucun", "standard", "superieur"]).toContain(actuel.eco_regime.niveau);
    const propose = runTool("verifier_pac", { plan: "propose", variantes: { objectif: "diversite" } }, [], sim) as { plan: string; regles: unknown[] };
    expect(propose.plan).toBe("propose");
    expect(propose.regles.length).toBeGreaterThan(0);
    expect(runTool("verifier_pac", {}, [], null)).toHaveProperty("erreur");
  });
});

describe("outil chiffrer_impact", () => {
  const profiles = () =>
    parseProfiles(["Grands Champs", "La Mare", "Le Bois"].map((n, i) => ({ id: n, nom: n, irrigable: false, ouverte: i === 0, profil: profileFromDiagnostic(diag, undefined, [{ year: 2025, code: i === 2 ? "CZH" : "BTH" }]) })));
  it("chiffre un changement de culture sur une parcelle", () => {
    const r = runTool("chiffrer_impact", { portee: "parcelle", culture: "pois", couvert: "cc_moutarde" }, profiles(), null) as { parcelle: string; indicateurs: { indicateur: string; par_ha: number | null }[] };
    expect(r.parcelle).toBe("Grands Champs");
    const azote = r.indicateurs.find((i) => /azot/i.test(i.indicateur));
    expect(azote?.par_ha).toBeGreaterThan(100);
  });
  it("chiffre tout le plan proposé avec une phrase de synthèse", () => {
    const r = runTool("chiffrer_impact", { portee: "exploitation", variantes: { imposer: [{ parcelle: "La Mare", culture: "pois" }] } }, profiles(), parseSimulation(payload())) as { synthese: string; totaux: { nitrogenKg: number } };
    expect(r.synthese).toMatch(/parcelles/);
    expect(r.totaux.nitrogenKg).toBeGreaterThan(0);
  });
});

describe("correctifs de l'audit des moteurs", () => {
  const profiles = () =>
    parseProfiles(["Grands Champs", "La Mare", "Le Bois"].map((n, i) => ({ id: n, nom: n, irrigable: false, ouverte: i === 0, profil: profileFromDiagnostic(diag, undefined, [{ year: 2025, code: "BTH" }]) })));

  it("refuse une restriction qui ne laisse aucune culture au lieu de tout autoriser", () => {
    const sim = parseSimulation(payload())!;
    const r = simulatePlan(sim, { cultures_autorisees: ["truffe"] });
    expect(r.admissible).toBe(false);
    expect(r.plan_propose).toBeNull();
    expect(r.remarques.join(" ")).toMatch(/truffe/);
  });

  it("signale une part maximale donnée en fraction et tolère un imposer mal formé", () => {
    const sim = parseSimulation(payload())!;
    const r = simulatePlan(sim, { part_max_culture_pct: 0.4, imposer: {} as never });
    expect(r.remarques.join(" ")).toMatch(/part_max_culture_pct/);
    expect(r.plan_propose).not.toBeNull();
  });

  it("l'impact sur l'eau reprend l'irrigation du plan (aucune ici)", () => {
    const sim = parseSimulation(payload());
    const plan = runTool("simuler_assolement", {}, profiles(), sim) as { plan_propose: { eau_irrigation_m3: number } };
    const r = runTool("chiffrer_impact", { portee: "exploitation" }, profiles(), sim) as { totaux: { irrigationWaterM3: number } };
    expect(plan.plan_propose.eau_irrigation_m3).toBe(0);
    expect(r.totaux.irrigationWaterM3).toBe(0);
  });

  it("refuse une association dans comparer_parcelles et un nom de parcelle ambigu", () => {
    expect(runTool("comparer_parcelles", { culture: "assoc_ble_pois" }, profiles(), null)).toHaveProperty("erreur");
    const amb = runTool("classer_cultures", { parcelle: "a" }, profiles(), null) as { erreur?: string };
    expect(amb.erreur).toMatch(/Plusieurs parcelles/);
  });
});
