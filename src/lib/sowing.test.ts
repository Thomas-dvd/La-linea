/**
 * Tests des repères de semis par espèce.
 */
import { describe, expect, it } from "vitest";
import { SOWING, plantsPerHa } from "./sowing";

describe("SOWING", () => {
  it("a des doses, écartements et profondeurs strictement positifs", () => {
    for (const [id, ref] of Object.entries(SOWING)) {
      expect(ref.depthCm, id).toBeGreaterThan(0);
      if (ref.mode === "kg") expect(ref.doseKgHa, id).toBeGreaterThan(0);
      else {
        expect(ref.rowCm, id).toBeGreaterThan(0);
        expect(ref.plantCm, id).toBeGreaterThan(0);
      }
    }
  });
  it("plante la pomme de terre à 10 cm et sème le blé au kilo", () => {
    expect(SOWING.pomme_de_terre).toEqual({ mode: "plants", rowCm: 75, plantCm: 35, depthCm: 10 });
    expect(SOWING.ble_tendre.mode).toBe("kg");
  });
});

describe("plantsPerHa", () => {
  it("compte les plants d'un hectare (10⁸ cm²)", () => {
    expect(plantsPerHa(100, 100)).toBe(10000);
    expect(plantsPerHa(50, 20)).toBe(100000);
  });
});
