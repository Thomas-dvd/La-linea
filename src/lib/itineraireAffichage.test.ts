// Tests unitaires de lib/itineraireAffichage.
import { describe, expect, it } from "vitest";
import type { SeedingDensityItem } from "../../Recommendation";
import { DOSE_SELON_PMG, libellesSemis } from "./itineraireAffichage";

const item = (over: Partial<SeedingDensityItem>): SeedingDensityItem => ({
  speciesId: "ble_tendre",
  commonName: "Blé tendre",
  role: "tuteur",
  pureDosePct: "60–70 %",
  grainsPerM2: "132–175 grains/m²",
  kgPerHa: "60–80 kg/ha (PMG 45 g)",
  referencePmgG: 45,
  seedSource: "Arvalis / Chambre d'agriculture : 220 à 250 grains/m². Recalculer avec le PMG du lot.",
  sowingWindow: "Calendrier générique du catalogue : Oct, Nov ; ajuster au bulletin régional.",
  sowingDepthCm: "2–3 cm",
  note: "",
  ...over,
});

describe("Libellés de semis de l'itinéraire", () => {
  it("donne la dose indicative au PMG de référence et la source courte", () => {
    const l = libellesSemis(item({}));
    expect(l.densite).toBe("132–175 grains/m²");
    expect(l.dose).toBe("60–80 kg/ha, indicatif au PMG de référence de 45 g");
    expect(l.sourceCourte).toBe("Arvalis / Chambre d'agriculture");
    expect(l.fenetre).toContain("Oct, Nov");
  });

  it("renvoie au PMG du lot quand la dose en kg/ha manque", () => {
    const l = libellesSemis(item({ speciesId: "orge", kgPerHa: null, referencePmgG: null }));
    expect(l.densite).toBe("132–175 grains/m²");
    expect(l.dose).toBe(DOSE_SELON_PMG);
  });

  it("donne le conseil de calcul sans référence sourcée", () => {
    const l = libellesSemis(
      item({
        grainsPerM2: null,
        kgPerHa: null,
        referencePmgG: null,
        seedSource: "Pas de référence sourcée dans le moteur : demander la densité au semencier, puis kg/ha = grains/m² × PMG du lot / 100.",
      }),
    );
    expect(l.densite).toBeNull();
    expect(l.dose).toBe(DOSE_SELON_PMG);
    expect(l.sourceCourte).toBe("pas de référence sourcée");
    expect(l.source).toMatch(/^Demander la densité au semencier/);
    expect(l.source).not.toContain("moteur");
  });
});
