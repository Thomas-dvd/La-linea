import { describe, expect, it } from "vitest";
import { PLANTS, scorePlant } from "./index";
import { PROFILE_NORD_PEVELE, PROFILE_SUD_OUEST_TOULOUSE } from "./fixtures.nord-sud";
import type { ParcelProfile } from "./types";

/**
 * Non-régression des bornes de `data/plants.json` révisées le 2026-12-06
 * (sources : docs/sources-moteur.md, section « Bornes des plantes »).
 */
const plant = (id: string) => PLANTS.find((p) => p.id === id)!;
const withPh = (p: ParcelProfile, ph: number): ParcelProfile => ({ ...p, soil: { ...p.soil, ph } });
const PROFILES = { nord: PROFILE_NORD_PEVELE, sud: PROFILE_SUD_OUEST_TOULOUSE };

describe("bornes des grandes cultures françaises", () => {
  for (const [name, profile] of Object.entries(PROFILES)) {
    it(`blé et orge ne sont pas exclus à pH 5,6 (${name})`, () => {
      for (const id of ["ble_tendre", "orge"]) {
        expect(scorePlant(plant(id), withPh(profile, 5.6)).score).toBeGreaterThanOrEqual(45);
      }
    });

    it(`lin n'est pas exclu à pH 7,3 (${name})`, () => {
      expect(scorePlant(plant("lin"), withPh(profile, 7.3)).score).toBeGreaterThan(20);
    });

    it(`betterave n'est pas exclue à pH 7,4 (${name})`, () => {
      expect(scorePlant(plant("betterave"), withPh(profile, 7.4)).score).toBeGreaterThan(20);
    });
  }

  it("lin et betterave gardent leur note du Nord sur un limon à pH 7,4", () => {
    const nord = withPh(PROFILE_NORD_PEVELE, 7.4);
    expect(scorePlant(plant("lin"), nord).score).toBeGreaterThanOrEqual(55);
    expect(scorePlant(plant("betterave"), nord).score).toBeGreaterThanOrEqual(70);
  });

  it("le sorgho n'est plus hors limites de pluie à 750 mm", () => {
    const s = scorePlant(plant("sorgho"), PROFILE_NORD_PEVELE);
    expect(s.warnings.some((w) => w.includes("hors limites absolues"))).toBe(false);
  });

  it("blé et orge acceptent les sols argileux lourds", () => {
    for (const id of ["ble_tendre", "orge"]) expect(plant(id).ecocrop.preferred_textures).toContain("lourd");
  });

  it("profondeur racinaire conforme à FAO-56 (tableau 22)", () => {
    for (const id of ["ble_tendre", "ble_dur", "orge", "avoine", "lin"]) expect(plant(id).root_depth).toBe("profonde");
    expect(plant("pois_chiche").root_depth).toBe("moyenne");
  });
});
