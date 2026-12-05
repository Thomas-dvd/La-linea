import { describe, expect, it } from "vitest";
import { CROPS } from "./crops";
import { BCAE7_CATEGORIE_PAR_CULTURE, checkPac, ECO_CATEGORIE_PAR_CULTURE, type PacResult } from "./pac";

const statut = (r: PacResult, id: string) => r.regles.find((x) => x.id === id)?.statut;

describe("PAC – correspondances", () => {
  it("chaque culture TERRA a une catégorie éco-régime et une catégorie BCAE 7", () => {
    for (const c of CROPS) {
      expect(ECO_CATEGORIE_PAR_CULTURE[c.id], c.id).toBeDefined();
      expect(BCAE7_CATEGORIE_PAR_CULTURE[c.id], c.id).toBeDefined();
    }
  });
});

describe("PAC – exploitation 100 % blé", () => {
  const r = checkPac({
    parcels: [
      { id: "a", name: "Grande pièce", areaHa: 30, cropId: "ble_tendre", previousCropIds: ["ble_tendre", "ble_tendre", "ble_tendre"] },
      { id: "b", name: "Le haut", areaHa: 20, cropId: "ble_tendre", previousCropIds: ["ble_tendre", "ble_tendre", "ble_tendre"] },
    ],
  });

  it("est non conforme à la BCAE 7 (ni rotation, ni diversification)", () => {
    expect(statut(r, "bcae7")).toBe("non conforme");
    expect(statut(r, "bcae7-diversification")).toBe("non conforme");
    expect(statut(r, "bcae7-rotation-annuelle")).toBe("non conforme");
    expect(statut(r, "bcae7-rotation-pluriannuelle")).toBe("non conforme");
  });

  it("n'atteint pas l'éco-régime (1 point céréales d'hiver)", () => {
    expect(r.ecoRegime.points).toBe(1);
    expect(r.ecoRegime.niveau).toBe("aucun");
  });

  it("chaque règle porte un détail chiffré, un conseil et une source", () => {
    for (const x of r.regles) {
      expect(x.detail.length).toBeGreaterThan(10);
      expect(x.conseil.length).toBeGreaterThan(5);
      expect(x.source.length).toBeGreaterThan(10);
    }
    expect(statut(r, "bcae8-terres-non-productives")).toBe("non applicable");
    expect(statut(r, "bcae8-elements-paysage")).toBe("à vérifier");
  });
});

describe("PAC – assolement diversifié blé, colza, orge, pois", () => {
  const r = checkPac({
    parcels: [
      { id: "1", name: "P1", areaHa: 40, cropId: "ble_tendre", previousCropIds: ["colza", "ble_tendre", "orge_hiver"] },
      { id: "2", name: "P2", areaHa: 20, cropId: "colza", previousCropIds: ["orge_hiver", "pois", "ble_tendre"] },
      { id: "3", name: "P3", areaHa: 20, cropId: "orge_hiver", previousCropIds: ["ble_tendre", "colza", "pois"] },
      { id: "4", name: "P4", areaHa: 20, cropId: "pois", previousCropIds: ["ble_tendre", "orge_hiver", "colza"] },
    ],
  });

  it("respecte la BCAE 7", () => {
    expect(statut(r, "bcae7")).toBe("conforme");
    expect(statut(r, "bcae7-diversification")).toBe("conforme");
    expect(statut(r, "bcae7-rotation-annuelle")).toBe("conforme");
    expect(statut(r, "bcae7-rotation-pluriannuelle")).toBe("conforme");
  });

  it("atteint le niveau supérieur de l'éco-régime (1 + 1 + 3 = 5 points)", () => {
    const pts = Object.fromEntries(r.ecoRegime.detail.map((d) => [d.categorie, d.points]));
    expect(pts.cereales_hiver).toBe(1);
    expect(pts.oleagineux_hiver).toBe(1);
    expect(pts.legumineuses).toBe(3);
    expect(r.ecoRegime.points).toBe(5);
    expect(r.ecoRegime.niveau).toBe("superieur");
  });

  it("niveau standard à 4 points (pois réduits sous 10 % mais > 5 ha)", () => {
    const r2 = checkPac({
      parcels: [
        { id: "1", name: "P1", areaHa: 60, cropId: "ble_tendre" },
        { id: "2", name: "P2", areaHa: 30, cropId: "colza" },
        { id: "3", name: "P3", areaHa: 10, cropId: "orge_hiver" },
        { id: "4", name: "P4", areaHa: 6, cropId: "pois" },
      ],
    });
    // pois : 6/106 = 5,7 % → 2 pts ; céréales d'hiver 1 ; oléagineux d'hiver 1 → 4
    expect(r2.ecoRegime.points).toBe(4);
    expect(r2.ecoRegime.niveau).toBe("standard");
  });
});

describe("PAC – petite exploitation", () => {
  it("≤ 10 ha de terres arables : exemptée de BCAE 7, 2 points éco-régime", () => {
    const r = checkPac({ parcels: [{ id: "x", name: "Unique", areaHa: 8, cropId: "ble_tendre", previousCropIds: ["ble_tendre", "ble_tendre", "ble_tendre"] }] });
    expect(statut(r, "bcae7")).toBe("non applicable");
    expect(statut(r, "bcae7-rotation-pluriannuelle")).toBe("non applicable");
    expect(r.ecoRegime.bonus.some((b) => b.points === 2)).toBe(true);
    expect(r.ecoRegime.points).toBe(3); // 1 (céréales d'hiver) + 2 (TA < 10 ha)
    expect(r.ecoRegime.niveau).toBe("aucun");
  });

  it("> 75 % des terres arables en herbe / légumineuses : exemptée de BCAE 7", () => {
    const r = checkPac({
      parcels: [
        { id: "a", name: "Prairie", areaHa: 30, cropId: "ble_tendre", isGrassland: true },
        { id: "b", name: "Luzerne", areaHa: 10, cropId: "luzerne" },
        { id: "c", name: "Blé", areaHa: 10, cropId: "ble_tendre", previousCropIds: ["ble_tendre", "ble_tendre", "ble_tendre"] },
      ],
    });
    expect(statut(r, "bcae7")).toBe("non applicable");
  });

  it("10–30 ha : deux cultures suffisent pour la diversification", () => {
    const r = checkPac({
      parcels: [
        { id: "a", name: "A", areaHa: 14, cropId: "ble_tendre" },
        { id: "b", name: "B", areaHa: 6, cropId: "mais_grain" },
      ],
    });
    expect(statut(r, "bcae7-diversification")).toBe("conforme");
    expect(statut(r, "bcae7")).toBe("conforme");
    expect(statut(r, "bcae7-rotation-annuelle")).toBe("à vérifier"); // historique absent
  });
});

describe("PAC – prudence", () => {
  it("historique manquant et diversification insuffisante : à vérifier, jamais conforme", () => {
    const r = checkPac({
      parcels: [
        { id: "a", name: "A", areaHa: 45, cropId: "ble_tendre" },
        { id: "b", name: "B", areaHa: 5, cropId: "colza" },
      ],
    });
    expect(statut(r, "bcae7-diversification")).toBe("non conforme");
    expect(statut(r, "bcae7")).toBe("à vérifier");
  });

  it("terres arables non renseignées : diversification à vérifier", () => {
    const r = checkPac({
      totalArableHa: 100,
      parcels: [
        { id: "a", name: "A", areaHa: 40, cropId: "ble_tendre" },
        { id: "b", name: "B", areaHa: 30, cropId: "colza" },
        { id: "c", name: "C", areaHa: 20, cropId: "orge_printemps" },
      ],
    });
    expect(statut(r, "bcae7-diversification")).toBe("à vérifier");
  });
});
