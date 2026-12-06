import { describe, expect, it } from "vitest";
import {
  classeDrainage,
  eauUtileSaxtonRawls,
  horizonsRu,
  profilDepuisSoilGrids,
  reserveUtile,
  textureClass,
  type HorizonRu,
  type SoilGridsResponse,
} from "./soil";
import fixtures from "./fixtures/soilgrids-hauts-de-france.json";

describe("Saxton & Rawls (2006) : coefficients du tableau 1", () => {
  it("loam (sable 40 %, argile 20 %, MO 2,5 %) : calcul à la main des équations 1 et 2", () => {
    // θ1500t = −0,024×0,4 + 0,487×0,2 + 0,006×2,5 + 0,005×0,4×2,5 − 0,013×0,2×2,5 + 0,068×0,4×0,2 + 0,031 = 0,13774
    // θ1500 = 0,13774 + (0,14×0,13774 − 0,02) = 0,13702
    // θ33t = −0,251×0,4 + 0,195×0,2 + 0,011×2,5 + 0,006×0,4×2,5 − 0,027×0,2×2,5 + 0,452×0,4×0,2 + 0,299 = 0,29376
    // θ33 = 0,29376 + (1,283×0,29376² − 0,374×0,29376 − 0,015) = 0,27961
    expect(eauUtileSaxtonRawls(40, 20, 2.5)).toBeCloseTo(0.27961 - 0.13702, 4);
  });

  it("borne argile à 60 % et MO à 8 % (domaine de validité de l'article)", () => {
    expect(eauUtileSaxtonRawls(10, 75, 2)).toBe(eauUtileSaxtonRawls(10, 60, 2));
    expect(eauUtileSaxtonRawls(30, 20, 15)).toBe(eauUtileSaxtonRawls(30, 20, 8));
  });
});

describe("triangle USDA : bornes des 12 classes", () => {
  // Juste de part et d'autre de chaque limite (argile, sable, limon)
  const cas: [number, number, number, RegExp][] = [
    [2, 88, 10, /USDA sand\)/], // limon + 1,5 × argile = 13 < 15
    [2, 84, 14, /USDA loamy sand/], // 17 ≥ 15 et limon + 2 × argile = 18 < 30
    [10, 51.5, 38.5, /USDA loam\)/],
    [10, 52.5, 37.5, /USDA sandy loam/],
    [6, 45, 49, /USDA sandy loam/], // moins de 7 % d'argile, moins de 50 % de limon
    [6, 43, 51, /USDA silt loam/],
    [11.5, 8, 80.5, /USDA silt\)/],
    [12.5, 7.5, 80, /USDA silt loam/],
    [26.5, 23.5, 50, /USDA silt loam/],
    [27.5, 20.5, 52, /USDA clay loam/],
    [27.5, 19.5, 53, /USDA silty clay loam/],
    [19, 54, 27, /USDA sandy loam/],
    [21, 52, 27, /USDA sandy clay loam/],
    [34, 46, 20, /USDA sandy clay loam/],
    [36, 46, 18, /USDA sandy clay\)/],
    [39, 44, 17, /USDA clay loam/],
    [41, 20, 39, /USDA clay\)/],
    [41, 18, 41, /USDA silty clay\)/],
  ];
  it.each(cas)("argile %d, sable %d, limon %d", (c, sa, si, attendu) => {
    expect(textureClass(c, sa, si)).toMatch(attendu);
  });
});

describe("réserve utile : horizons manquants", () => {
  const h = (hautCm: number, epaisseurCm: number, sandPct: number): HorizonRu => ({
    hautCm,
    epaisseurCm,
    sandPct,
    clayPct: 20,
    organicMatterPct: 1,
    coarsePct: 0,
  });

  it("un horizon absent au milieu est comblé par l'horizon du dessus, sans décaler la profondeur", () => {
    const ru = reserveUtile([h(0, 30, 20), h(60, 40, 60)]);
    const attendu = eauUtileSaxtonRawls(20, 20, 1) * 600 + eauUtileSaxtonRawls(60, 20, 1) * 400;
    expect(ru.mm).toBeCloseTo(attendu, 6);
    expect(ru.prolonge).toBe(true);
  });

  it("un profil complet n'est pas signalé comme prolongé", () => {
    const ru = reserveUtile([h(0, 30, 20), h(30, 30, 20), h(60, 40, 20)]);
    expect(ru.mm).toBeCloseTo(eauUtileSaxtonRawls(20, 20, 1) * 1000, 6);
    expect(ru.prolonge).toBe(false);
  });

  it("les horizons au-delà de 100 cm sont ignorés", () => {
    const ru = reserveUtile([h(0, 100, 20), h(100, 100, 80)]);
    expect(ru.mm).toBeCloseTo(eauUtileSaxtonRawls(20, 20, 1) * 1000, 6);
  });
});

/**
 * Trois sols réels des Hauts-de-France (réponses SoilGrids figées le 2026-12-06).
 * Ordre de grandeur attendu pour un limon profond : 180 à 250 mm, mais sur toute la profondeur d'enracinement
 * (souvent plus de 1 m). Ici la réserve est calculée sur 100 cm et SoilGrids prédit 6 à 11 % d'éléments
 * grossiers (cfvo) dans ces limons, ce qui retire 10 à 20 mm : on obtient 150 à 160 mm, soit 165 à 175 mm
 * sans cailloux. L'écart vient de ces deux hypothèses, pas des équations.
 */
describe("cas réels SoilGrids (Pévèle, Santerre, Avesnois)", () => {
  const cas = fixtures.cas as Record<string, { lat: number; lon: number; reponse: SoilGridsResponse }>;
  const attendus: Record<string, { texture: RegExp; ru: [number, number] }> = {
    pevele: { texture: /USDA silt loam/, ru: [145, 170] },
    santerre: { texture: /USDA silty clay loam/, ru: [140, 165] },
    avesnois: { texture: /USDA silty clay loam/, ru: [140, 165] },
  };

  it.each(Object.keys(attendus))("%s : texture limoneuse et réserve utile de l'ordre de 150 mm sur 1 m", (nom) => {
    const p = profilDepuisSoilGrids(cas[nom].reponse)!;
    expect(p.textureClass).toMatch(attendus[nom].texture);
    expect(p.availableWaterCapacityMm).toBeGreaterThanOrEqual(attendus[nom].ru[0]);
    expect(p.availableWaterCapacityMm).toBeLessThanOrEqual(attendus[nom].ru[1]);
    expect(p.drainageClass).toBe("modere");
    expect(p.awcMethod).not.toMatch(/comblés/);
  });

  it.each(Object.keys(attendus))("%s : sans cailloux, 160 à 180 mm sur 1 m", (nom) => {
    const sansCailloux = horizonsRu(cas[nom].reponse).map((x) => ({ ...x, coarsePct: 0 }));
    const { mm } = reserveUtile(sansCailloux);
    expect(mm).toBeGreaterThan(160);
    expect(mm).toBeLessThan(180);
  });

  it("drainage présumé : seuils de texture", () => {
    expect(classeDrainage(70, 5)).toBe("filtrant");
    expect(classeDrainage(10, 45)).toBe("hydromorphe");
    expect(classeDrainage(20, 30)).toBe("modere");
  });
});
