import { describe, expect, it } from "vitest";
import { PLANTS, recommendCrops, scorePlant } from "./index";
import { coolYearMaturityDoy, summerThermalBalance } from "./suitability";
import { ASSOCIATIONS } from "./matcher";
import { PROFILE_NORD_PEVELE, PROFILE_SUD_OUEST_TOULOUSE } from "./fixtures.nord-sud";

const plant = (id: string) => PLANTS.find((p) => p.id === id)!;

describe("cultures d'été : somme de températures, maturité et eau", () => {
  it("ne place pas tournesol + soja dans le top 3 d'une parcelle type Nord (Pévèle)", () => {
    for (const irrigated of [false, true]) {
      const top3 = recommendCrops(PROFILE_NORD_PEVELE, "rendement", { irrigated }).top_associations.slice(0, 3);
      expect(top3.map((a) => a.id)).not.toContain("tournesol_soja");
      expect(top3.map((a) => a.id)).not.toContain("sorgho_soja");
    }
  });

  it("signale que le tournesol ne mûrit pas sûrement en année moyenne dans le Nord", () => {
    const tb = summerThermalBalance(plant("tournesol"), PROFILE_NORD_PEVELE)!;
    expect(tb.available_gdd).toBeLessThan(tb.need.need_ref);
    const s = scorePlant(plant("tournesol"), PROFILE_NORD_PEVELE);
    expect(s.score).toBeLessThanOrEqual(55);
    expect(s.warnings.some((w) => w.includes("°C·j"))).toBe(true);
  });

  it("garde céréales d'hiver et légumineuses en tête dans le Nord", () => {
    const top3 = recommendCrops(PROFILE_NORD_PEVELE).top_associations.slice(0, 3);
    for (const a of top3) {
      expect(a.species.map((s) => plant(s.id).season)).not.toContain("ete");
      expect(a.species.some((s) => plant(s.id).nitrogen_fixer)).toBe(true);
    }
  });

  it("garde le tournesol en tête et propose tournesol + soja dans le Sud-Ouest (Toulouse)", () => {
    const tb = summerThermalBalance(plant("tournesol"), PROFILE_SUD_OUEST_TOULOUSE)!;
    expect(tb.available_gdd).toBeGreaterThanOrEqual(tb.need.need_ref);
    const s = scorePlant(plant("tournesol"), PROFILE_SUD_OUEST_TOULOUSE);
    expect(s.score).toBeGreaterThan(65);
    expect(s.warnings.join(" ")).not.toMatch(/Récolte (très )?tardive/);
    // En sec, le LER publié (0,96 à 1,15, essais du Sud-Ouest) ne place plus l'association devant les
    // céréales associées : elle reste proposée en irrigué.
    const irrigated = recommendCrops(PROFILE_SUD_OUEST_TOULOUSE, "rendement", { irrigated: true });
    const ts = irrigated.top_associations.find((a) => a.id === "tournesol_soja");
    expect(ts).toBeDefined();
    expect(ts!.warnings.join(" ")).not.toMatch(/°C·j/);
  });

  it("laisse mûrir un soja 000 dans le Nord (Terres Inovia : groupes 000 et 00 en Picardie et Normandie)", () => {
    const tb = summerThermalBalance(plant("soja"), PROFILE_NORD_PEVELE)!;
    expect(tb.need.base_c).toBe(6);
    expect(tb.available_gdd).toBeGreaterThanOrEqual(tb.need.need_ref);
    expect(scorePlant(plant("soja"), PROFILE_NORD_PEVELE).warnings.join(" ")).not.toMatch(/°C·j/);
  });

  it("ne réserve pas le tournesol à l'irrigation dans le Sud-Ouest (culture conduite en sec)", () => {
    const s = scorePlant(plant("tournesol"), PROFILE_SUD_OUEST_TOULOUSE);
    expect(s.warnings.some((w) => w.startsWith("Possible seulement avec irrigation"))).toBe(false);
    expect(s.score).toBeGreaterThan(45);
  });

  it("annonce « possible seulement avec irrigation » quand plus de la moitié du rendement est perdue", () => {
    // Toulouse sur un sol à faible réserve utile (60 mm/m, soit 100 mm sur les 1,7 m de racines du maïs,
    // FAO-56 Tableau 22) : rétention FAO-33 sous 50 %
    const dry = structuredClone(PROFILE_SUD_OUEST_TOULOUSE);
    dry.soil.drainage.available_water_capacity_mm = 60;
    const s = scorePlant(plant("mais"), dry);
    expect(s.water_balance!.yield_retention_pct).toBeLessThan(50);
    expect(s.warnings.some((w) => w.startsWith("Possible seulement avec irrigation"))).toBe(true);
    expect(s.score).toBeLessThanOrEqual(s.water_balance!.yield_retention_pct);
    const irrigated = scorePlant(plant("mais"), dry, { irrigated: true });
    expect(irrigated.warnings.some((w) => w.startsWith("Possible seulement avec irrigation"))).toBe(false);
  });
});

/** Normales mensuelles réelles 2016-2025 (NASA POWER), relevées avec scripts/verif-cas-reels.ts. */
const NORMALES = {
  bersee: [3.3, 4.8, 6.9, 9.7, 13.6, 17.3, 18.6, 18.7, 15.8, 12.0, 7.0, 4.7],
  avesnois: [2.4, 4.1, 6.3, 9.2, 13.2, 17.1, 18.2, 18.2, 15.2, 11.2, 6.2, 3.9],
  gers: [6.0, 8.1, 9.7, 12.5, 16.2, 21.0, 23.6, 24.2, 20.1, 16.1, 10.3, 8.0],
};

/** Profil Pévèle du jeu de test avec d'autres températures mensuelles. */
function avecTemperatures(temps: number[]) {
  const p = structuredClone(PROFILE_NORD_PEVELE);
  p.climate.temperatures.monthly_mean_c = temps;
  p.climate.temperatures.annual_mean_c = Math.round((temps.reduce((a, b) => a + b, 0) / 12) * 10) / 10;
  return p;
}

describe("tournesol : récolte tardive les années fraîches (Terres Inovia)", () => {
  it("ne laisse plus le tournesol à 80/100 à Bersée, même quand la somme moyenne suffit", () => {
    const profile = avecTemperatures(NORMALES.bersee);
    const tb = summerThermalBalance(plant("tournesol"), profile)!;
    // L'ancien contrôle (somme de l'année moyenne) passait : c'est la date de maturité qui pèche
    expect(tb.available_gdd).toBeGreaterThanOrEqual(tb.need.need_ref);
    expect(coolYearMaturityDoy(plant("tournesol"), profile)!).toBeGreaterThan(273);
    const s = scorePlant(plant("tournesol"), profile);
    expect(s.score).toBeLessThanOrEqual(55);
    expect(s.warnings.some((w) => w.startsWith("Récolte tardive les années fraîches"))).toBe(true);
  });

  it("annonce un risque de non-récolte dans l'Avesnois (maturité après le 15 octobre une année fraîche)", () => {
    const s = scorePlant(plant("tournesol"), avecTemperatures(NORMALES.avesnois));
    expect(s.score).toBeLessThanOrEqual(40);
    expect(s.warnings.join(" ")).toMatch(/risque de non-récolte/);
  });

  it("ne pénalise pas le tournesol du Gers (maturité avant fin août même une année fraîche)", () => {
    const profile = avecTemperatures(NORMALES.gers);
    expect(coolYearMaturityDoy(plant("tournesol"), profile)!).toBeLessThanOrEqual(243);
    expect(scorePlant(plant("tournesol"), profile).warnings.join(" ")).not.toMatch(/Récolte (très )?tardive/);
  });

  it("ne classe pas tournesol + soja dans le top 3 à Bersée", () => {
    const profile = avecTemperatures(NORMALES.bersee);
    for (const irrigated of [false, true]) {
      const ids = recommendCrops(profile, "rendement", { irrigated }).top_associations.slice(0, 3).map((a) => a.id);
      expect(ids).not.toContain("tournesol_soja");
    }
  });

  it("n'applique pas la règle de récolte tardive au soja (pas de source équivalente)", () => {
    const profile = avecTemperatures(NORMALES.bersee);
    expect(coolYearMaturityDoy(plant("soja"), profile)).toBeNull();
    expect(scorePlant(plant("soja"), profile).warnings.join(" ")).not.toMatch(/Récolte/);
  });

  it("emploie le LER publié de tournesol + soja (Lande et al. 2012, 2 rangs / 4 rangs)", () => {
    const ts = ASSOCIATIONS.find((a) => a.id === "tournesol_soja")!;
    expect(ts.ler_source!.statut).toBe("publie");
    expect(ts.estimated_ler).toEqual({ min: 0.96, max: 1.15 });
    expect(ts.ler_source!.url).toMatch(/^https:\/\/www\.isasunflower\.org\//);
  });
});
