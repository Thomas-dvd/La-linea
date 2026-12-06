import { describe, expect, it } from "vitest";
import { PROFILE_NORD_PEVELE } from "./fixtures.nord-sud";
import {
  rotationPenaltyFromHistory,
  rotationReturnPenalty,
  speciesHistoryFromProfile,
  speciesIdFromCrop,
} from "./rotation";
import { recommendCrops, PLANTS } from "./matcher";
import { familyRotationHit, scorePlant } from "./suitability";
import type { ParcelProfile } from "./types";

type Row = { year: number; code_cultu: string; label: string };

/** Profil de test avec un historique RPG donné (ordre libre : le code doit le trier). */
function withHistory(rows: Row[]): ParcelProfile {
  const latest = [...rows].sort((a, b) => b.year - a.year)[0];
  return {
    ...PROFILE_NORD_PEVELE,
    history: {
      previous_crop: latest
        ? { ...latest, botanical_family: null, catch_crops: [] }
        : { year: null, code_cultu: null, label: null, botanical_family: null, catch_crops: [] },
      rotation_history: rows,
      local_sanitary_pressures: { pests: [], diseases: [] },
    },
  } as ParcelProfile;
}

const plant = (id: string) => PLANTS.find((p) => p.id === id)!;
const pen = (ids: string[], history: string[][]) => rotationPenaltyFromHistory(ids, history).penalty;

describe("rotation : lecture des codes RPG", () => {
  it("ne prend pas la prairie permanente (PPH) ni les PPAM pérennes (PPP) pour du pois", () => {
    expect(speciesIdFromCrop("PPH", "Prairie permanente - herbe prédominante")).toBeNull();
    expect(speciesIdFromCrop("PPP", "Autre plante à parfum, aromatique et médicinale pérenne")).toBeNull();
  });

  it("reconnaît les vrais codes du pois, de la féverole et du triticale", () => {
    expect(speciesIdFromCrop("PHI", "Pois d'hiver")).toBe("pois");
    expect(speciesIdFromCrop("PPR", "Pois de printemps semé avant le 31/05")).toBe("pois");
    expect(speciesIdFromCrop("FVL", "Féverole semée avant le 31/05")).toBe("feverole");
    expect(speciesIdFromCrop("TTH", "Triticale d'hiver")).toBe("triticale");
    expect(speciesIdFromCrop("PFH", "Autre pois fourrager d'hiver")).toBe("pois");
  });

  it("ne déduit pas une seule espèce d'un mélange", () => {
    const label = "Mélange de protéagineux (pois et/ou lupin et/ou féverole) prépondérants semés avant le 31/05 et de céréales";
    expect(speciesIdFromCrop("MPC", label)).toBeNull();
  });
});

describe("rotation : ordre des années RPG", () => {
  it("trie l'historique du plus récent au plus ancien", () => {
    const p = withHistory([
      { year: 2022, code_cultu: "CZH", label: "Colza d'hiver" },
      { year: 2024, code_cultu: "BTH", label: "Blé tendre d'hiver" },
      { year: 2023, code_cultu: "ORH", label: "Orge d'hiver" },
    ]);
    expect(speciesHistoryFromProfile(p)).toEqual([["ble_tendre"], ["orge"], ["colza"]]);
  });

  it("laisse une campagne vide pour un millésime absent", () => {
    const p = withHistory([
      { year: 2024, code_cultu: "BTH", label: "Blé tendre d'hiver" },
      { year: 2022, code_cultu: "PHI", label: "Pois d'hiver" },
    ]);
    expect(speciesHistoryFromProfile(p)).toEqual([["ble_tendre"], [], ["pois"]]);
    const warn = rotationReturnPenalty(["orge", "pois"], p).warnings.join(" ");
    expect(warn).toContain("revient 3 an(s)");
  });

  it("règle de famille N-2 / N-3 : compte en années, pas en positions", () => {
    const n3 = withHistory([
      { year: 2024, code_cultu: "BTH", label: "Blé tendre d'hiver" },
      { year: 2022, code_cultu: "PHI", label: "Pois d'hiver" },
    ]);
    expect(familyRotationHit(plant("soja"), n3)?.campaignsAgo).toBe(3);
    const n4 = withHistory([
      { year: 2024, code_cultu: "BTH", label: "Blé tendre d'hiver" },
      { year: 2021, code_cultu: "PHI", label: "Pois d'hiver" },
    ]);
    // Deuxième ligne de l'historique mais quatre campagnes avant : hors de la fenêtre N-2 / N-3
    expect(familyRotationHit(plant("soja"), n4)).toBeNull();
    expect(scorePlant(plant("soja"), n4).subscores.rotation).not.toBe(75);
  });
});

describe("rotation : délais de retour", () => {
  it("pois : au plus une fois tous les 5 ans (Aphanomyces)", () => {
    expect(pen(["pois"], [[], [], [], ["pois"]])).toBeGreaterThan(0);
    expect(pen(["pois"], [[], [], [], [], ["pois"]])).toBe(0);
  });

  it("féverole : 6 ans minimum entre deux féveroles", () => {
    expect(pen(["feverole"], [[], [], [], [], ["feverole"]])).toBeGreaterThan(0);
    expect(pen(["feverole"], [[], [], [], [], [], ["feverole"]])).toBe(0);
  });

  it("colza : au plus une année sur trois", () => {
    expect(pen(["colza"], [[], ["colza"]])).toBeGreaterThan(0);
    expect(pen(["colza"], [[], [], ["colza"]])).toBe(0);
  });

  it("légumineuses à graines entre elles : 5 ans", () => {
    const soon = rotationPenaltyFromHistory(["lentille"], [[], [], [], ["pois"]]);
    expect(soon.penalty).toBeGreaterThan(0);
    expect(soon.warnings.join(" ")).toContain("légumineuse à graines");
    expect(pen(["lentille"], [[], [], [], [], ["pois"]])).toBe(0);
    // La luzerne n'est pas une légumineuse à graines
    expect(pen(["lentille"], [["luzerne"]])).toBe(0);
  });

  it("blé sur blé : piétin-échaudage", () => {
    const res = rotationPenaltyFromHistory(["ble_tendre"], [["ble_tendre"]]);
    expect(res.penalty).toBeGreaterThan(0);
    expect(res.warnings.join(" ")).toContain("piétin-échaudage");
  });

  it("paille après maïs ou sorgho : fusariose", () => {
    expect(rotationPenaltyFromHistory(["orge"], [["mais"]]).warnings.join(" ")).toContain("fusariose");
    expect(rotationPenaltyFromHistory(["orge"], [["sorgho"]]).penalty).toBeGreaterThan(0);
    expect(pen(["orge"], [["colza"]])).toBe(0);
  });

  it("piétin-verse : deux pailles sur les trois dernières campagnes", () => {
    const res = rotationPenaltyFromHistory(["orge"], [["colza"], ["ble_tendre"], ["avoine"]]);
    expect(res.warnings.join(" ")).toContain("piétin-verse");
    expect(pen(["orge"], [["colza"], ["ble_tendre"], ["tournesol"]])).toBe(0);
  });
});

describe("rotation : pas de double comptage avec la règle de famille", () => {
  it("pois sur pois : la pénalité d'espèce ne s'ajoute pas en entier à la règle de famille", () => {
    const p = withHistory([{ year: 2024, code_cultu: "PHI", label: "Pois d'hiver" }]);
    const pois = scorePlant(plant("pois"), p);
    const orge = scorePlant(plant("orge"), p);
    expect(pois.subscores.rotation).toBe(55);
    const full = rotationReturnPenalty(["orge", "pois"], p);
    const net = rotationReturnPenalty(["orge", "pois"], p, [orge.score, pois.score]);
    expect(full.overlap.pois).toBeGreaterThan(0);
    expect(net.penalty).toBeLessThan(full.penalty);
    // L'alerte sourcée reste affichée
    expect(net.warnings.join(" ")).toContain("Aphanomyces");
  });

  it("blé sur blé : seul l'excédent de la règle d'espèce sur la règle de famille est retiré", () => {
    const p = withHistory([{ year: 2024, code_cultu: "BTH", label: "Blé tendre d'hiver" }]);
    const ble = scorePlant(plant("ble_tendre"), p);
    const fev = scorePlant(plant("feverole"), p);
    expect(ble.subscores.rotation).toBe(85);
    const net = rotationReturnPenalty(["ble_tendre", "feverole"], p, [ble.score, fev.score]);
    expect(net.penalty).toBeGreaterThan(0);
    expect(net.penalty).toBeLessThan(15);
  });

  it("une campagne non couverte par la règle de famille reste pénalisée en entier", () => {
    // Féverole cinq ans avant : hors de la fenêtre N-1 à N-3 de suitability.ts
    const p = withHistory([
      { year: 2024, code_cultu: "BTH", label: "Blé tendre d'hiver" },
      { year: 2023, code_cultu: "CZH", label: "Colza d'hiver" },
      { year: 2022, code_cultu: "ORH", label: "Orge d'hiver" },
      { year: 2021, code_cultu: "TRN", label: "Tournesol" },
      { year: 2020, code_cultu: "FVL", label: "Féverole semée avant le 31/05" },
    ]);
    const fev = scorePlant(plant("feverole"), p);
    const res = rotationReturnPenalty(["orge", "feverole"], p, [80, fev.score]);
    expect(res.overlap).toEqual({});
    expect(res.penalty).toBeGreaterThanOrEqual(20);
  });

  it("le score d'une association avec pois baisse après un pois, sans être compté deux fois", () => {
    const afterPea = withHistory([{ year: 2024, code_cultu: "PHI", label: "Pois d'hiver" }]);
    const afterRape = withHistory([{ year: 2024, code_cultu: "CZH", label: "Colza d'hiver" }]);
    const score = (p: ParcelProfile) => recommendCrops(p, "rendement").top_associations.find((a) => a.id === "orge_pois")?.score;
    const rape = score(afterRape)!;
    const pea = score(afterPea) ?? 0;
    expect(pea).toBeLessThan(rape - 10);
    // Règle de famille (≈ 18 points) + règle d'espèce entière (20 points) ferait ≈ 38 points
    expect(rape - pea).toBeLessThan(30);
  });
});
