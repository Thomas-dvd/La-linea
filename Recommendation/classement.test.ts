/**
 * Non-régression du classement des cultures : eau des cultures d'été (score proportionnel à la perte,
 * irrigation annoncée seulement au-delà de la moitié du rendement perdu), successions de Poacées et
 * liste des cultures individuelles affichée.
 */
import { describe, expect, it } from "vitest";
import { PLANTS, recommendCrops, rotationReturnPenalty, scorePlant, type ParcelProfile } from "./index";
import { DRY_YIELD_RETENTION_FLOOR } from "./suitability";
import { isListedCrop } from "./matcher";
import { PROFILE_NORD_PEVELE, PROFILE_SUD_OUEST_TOULOUSE } from "./fixtures.nord-sud";

const plant = (id: string) => PLANTS.find((p) => p.id === id)!;
const irrigationOnly = (w: string[]) => w.some((x) => x.startsWith("Possible seulement avec irrigation"));

function withPrevious(base: ParcelProfile, code: string, label: string): ParcelProfile {
  const p = structuredClone(base);
  p.history.previous_crop = { year: 2025, code_cultu: code, label, botanical_family: null, catch_crops: [] };
  p.history.rotation_history = [{ year: 2025, code_cultu: code, label }] as ParcelProfile["history"]["rotation_history"];
  return p;
}

describe("eau des cultures d'été en sec", () => {
  it("fait baisser le score en proportion de la perte, sans marche d'escalier", () => {
    let previous: number | null = null;
    for (let awc = 220; awc >= 40; awc -= 10) {
      const p = structuredClone(PROFILE_SUD_OUEST_TOULOUSE);
      p.soil.drainage.available_water_capacity_mm = awc;
      const s = scorePlant(plant("mais"), p);
      const retention = s.water_balance!.yield_retention_pct;
      expect(s.score).toBeLessThanOrEqual(retention);
      expect(irrigationOnly(s.warnings)).toBe(retention < DRY_YIELD_RETENTION_FLOOR);
      if (previous != null) expect(previous - s.score).toBeLessThanOrEqual(5);
      previous = s.score;
    }
  });

  it("ne réserve pas betterave, maïs et pomme de terre à l'irrigation dans le Nord (conduits en sec)", () => {
    for (const id of ["betterave", "mais", "pomme_de_terre"]) {
      const s = scorePlant(plant(id), PROFILE_NORD_PEVELE);
      expect(irrigationOnly(s.warnings)).toBe(false);
    }
    // Plus de plafond à 45 : la betterave garde le score de son facteur limitant
    expect(scorePlant(plant("betterave"), PROFILE_NORD_PEVELE).score).toBeGreaterThan(60);
  });
});

describe("successions de Poacées", () => {
  it("ne pénalise pas un maïs après une orge d'hiver (alternance hiver / été)", () => {
    const s = scorePlant(plant("mais"), withPrevious(PROFILE_NORD_PEVELE, "ORH", "Orge d'hiver"));
    expect(s.subscores.rotation).toBeGreaterThanOrEqual(95);
    expect(s.warnings.join(" ")).not.toMatch(/Même famille/);
  });

  it("ne traite pas une prairie de ray-grass après maïs comme une céréale sur céréale", () => {
    const s = scorePlant(plant("ray_grass"), withPrevious(PROFILE_NORD_PEVELE, "MIS", "Maïs"));
    expect(s.subscores.rotation).toBeGreaterThanOrEqual(95);
    expect(s.warnings.join(" ")).not.toMatch(/Même famille/);
  });

  it("compte la fusariose d'un blé après maïs une seule fois (rotation.ts), pas avec la règle de famille", () => {
    const p = withPrevious(PROFILE_NORD_PEVELE, "MIS", "Maïs");
    const wheat = scorePlant(plant("ble_tendre"), p);
    expect(wheat.subscores.rotation).toBeGreaterThanOrEqual(95);
    expect(wheat.warnings.join(" ")).not.toMatch(/Même famille/);
    const rot = rotationReturnPenalty(["ble_tendre"], p, [wheat.score]);
    expect(rot.penalty).toBe(10);
    expect(rot.warnings.join(" ")).toMatch(/fusariose/);
  });

  it("garde la pénalité modérée pour une paille après une paille", () => {
    const s = scorePlant(plant("orge"), withPrevious(PROFILE_NORD_PEVELE, "BTH", "Blé tendre d'hiver"));
    expect(s.subscores.rotation).toBe(85);
    expect(s.warnings.join(" ")).toMatch(/Même famille/);
  });
});

describe("liste des cultures individuelles (top_crops)", () => {
  const COVERS_AND_COMPANIONS = ["vesce", "trefle_incarnat", "phacelie", "moutarde_blanche", "bourrache", "oeillet_d_inde", "mache"];

  it("ne propose ni couvert, ni compagne, ni légume en grandes cultures", () => {
    for (const profile of [PROFILE_NORD_PEVELE, PROFILE_SUD_OUEST_TOULOUSE]) {
      const res = recommendCrops(profile);
      expect(res.top_crops.length).toBeGreaterThan(0);
      for (const c of res.top_crops) {
        expect(COVERS_AND_COMPANIONS).not.toContain(c.id);
        expect(c.category).not.toBe("aromatique");
        expect(isListedCrop(c, "rendement", false)).toBe(true);
      }
    }
    // Le blé tendre figure dans la liste du Nord hors retour sur blé (la parcelle type a un blé en précédent,
    // pénalisé par la rotation)
    const apresBetterave = withPrevious(PROFILE_NORD_PEVELE, "BTN", "Betterave non fourragère");
    const nord = recommendCrops(apresBetterave).top_crops.map((c) => c.id);
    expect(nord).toContain("ble_tendre");
  });

  it("ne liste que des légumes en maraîchage", () => {
    const res = recommendCrops(PROFILE_NORD_PEVELE, "maraichage");
    expect(res.top_crops.length).toBeGreaterThan(0);
    for (const c of res.top_crops) expect(c.category.startsWith("legume_")).toBe(true);
  });

  it("n'affiche les cultures de niche que si elles sont demandées", () => {
    const chanvre = scorePlant(plant("chanvre"), PROFILE_NORD_PEVELE);
    expect(isListedCrop(chanvre, "rendement", false)).toBe(false);
    expect(isListedCrop(chanvre, "rendement", true)).toBe(true);
  });
});
