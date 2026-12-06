/**
 * Tests du découpage d'une parcelle en bandes parallèles.
 */
import { describe, expect, it } from "vitest";
import { areaHa } from "./geo";
import { stripAreas, stripPlan, type StripSpec } from "./strips";
import type { ParcelGeometry } from "./types";

// Carré d'environ 100 m de côté vers 45° de latitude
const dLat = 100 / 110540;
const dLon = 100 / (111320 * Math.cos((45 * Math.PI) / 180));
const carre: ParcelGeometry = {
  type: "Polygon",
  coordinates: [[[2, 45], [2 + dLon, 45], [2 + dLon, 45 + dLat], [2, 45 + dLat], [2, 45]]],
};
const motif: StripSpec[] = [
  { name: "Blé", widthM: 12, heightM: 1, color: "#d4a017" },
  { name: "Féverole", widthM: 8, heightM: 1.2, color: "#4a7c3a" },
];

describe("stripPlan", () => {
  it("alterne les bandes du motif et couvre toute la parcelle", () => {
    const plan = stripPlan(carre, motif, 0);
    expect(plan.features.length).toBeGreaterThanOrEqual(9);
    expect(plan.features[0].properties.name).toBe("Blé");
    expect(plan.features[1].properties.name).toBe("Féverole");
    const total = Object.values(stripAreas(plan)).reduce((s, x) => s + x, 0);
    expect(total).toBeCloseTo(areaHa(carre), 3);
  });
  it("répartit la surface au prorata des largeurs", () => {
    const aires = stripAreas(stripPlan(carre, motif, 0));
    expect(aires["Blé"] / aires["Féverole"]).toBeCloseTo(12 / 8, 0);
  });
  it("renvoie un plan vide si aucune bande n'a de largeur", () => {
    expect(stripPlan(carre, [{ ...motif[0], widthM: 0 }], 45).features).toHaveLength(0);
  });
});
