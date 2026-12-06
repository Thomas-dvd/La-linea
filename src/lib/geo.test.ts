/**
 * Tests des outils géographiques : surface, centroïde, emprise, échantillonnage et formats.
 */
import { describe, expect, it } from "vitest";
import { areaHa, bboxOf, centroidOf, eur, fmt, sampleInside, surfaceParcelleHa } from "./geo";
import type { ParcelGeometry } from "./types";

// Carré d'environ 100 m de côté vers 45° de latitude (1 ha à quelques pour cent près)
const dLat = 100 / 110540;
const dLon = 100 / (111320 * Math.cos((45 * Math.PI) / 180));
const carre: ParcelGeometry = {
  type: "Polygon",
  coordinates: [[[2, 45], [2 + dLon, 45], [2 + dLon, 45 + dLat], [2, 45 + dLat], [2, 45]]],
};

describe("areaHa et surfaceParcelleHa", () => {
  it("calcule la surface du tracé en hectares", () => {
    expect(areaHa(carre)).toBeGreaterThan(0.98);
    expect(areaHa(carre)).toBeLessThan(1.02);
  });
  it("préfère la surface déclarée quand elle existe", () => {
    expect(surfaceParcelleHa({ geometry: carre, properties: { surf_parc: 3 } })).toBe(3);
    expect(surfaceParcelleHa({ geometry: carre, properties: { surf_parc: 0 } })).toBeCloseTo(areaHa(carre), 10);
  });
});

describe("centroidOf et bboxOf", () => {
  it("donne le centre et l'emprise du carré", () => {
    const [x, y] = centroidOf(carre);
    expect(x).toBeCloseTo(2 + dLon / 2, 6);
    expect(y).toBeCloseTo(45 + dLat / 2, 6);
    expect(bboxOf(carre)).toEqual([2, 45, 2 + dLon, 45 + dLat]);
  });
});

describe("sampleInside", () => {
  it("ne renvoie que des points dans l'emprise, au plus 100", () => {
    const pts = sampleInside(carre, 36);
    expect(pts.length).toBeGreaterThanOrEqual(3);
    expect(pts.length).toBeLessThanOrEqual(100);
    for (const [x, y] of pts) {
      expect(x).toBeGreaterThanOrEqual(2);
      expect(y).toBeLessThanOrEqual(45 + dLat);
    }
  });
});

describe("fmt et eur", () => {
  it("affiche « n.d. » pour une valeur absente ou non finie", () => {
    expect(fmt(null)).toBe("n.d.");
    expect(fmt(Number.NaN)).toBe("n.d.");
    expect(eur(undefined)).toBe("n.d.");
    expect(eur(Number.POSITIVE_INFINITY)).toBe("n.d.");
  });
  it("n'affiche jamais « -0 »", () => {
    expect(fmt(-0.2)).toBe("0");
    expect(eur(-0.3)).not.toContain("-");
  });
  it("formate un montant en euros", () => {
    expect(eur(1234)).toMatch(/1\s?234\s?€/);
  });
});
