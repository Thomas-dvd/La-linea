import { describe, expect, it } from "vitest";
import { ASSOCIATIONS as catalogue } from "./matcher";

describe("provenance des LER du catalogue", () => {
  it("renseigne une source de LER pour chaque association", () => {
    for (const a of catalogue) {
      expect(a.ler_source, a.id).toBeDefined();
      expect(["publie", "analogie", "estimation"]).toContain(a.ler_source!.statut);
      expect(a.ler_source!.reference.length, a.id).toBeGreaterThan(20);
    }
  });

  it("marque explicitement les fourchettes non publiées comme estimation", () => {
    for (const a of catalogue.filter((x) => x.ler_source?.statut === "estimation")) {
      expect(a.ler_source!.reference.startsWith("Estimation"), a.id).toBe(true);
    }
  });

  it("donne une adresse pour toute source publiée ou par analogie", () => {
    for (const a of catalogue.filter((x) => x.ler_source?.statut !== "estimation")) {
      expect(a.ler_source!.url, a.id).toMatch(/^https:\/\//);
    }
  });

  it("garde des fourchettes cohérentes", () => {
    for (const a of catalogue) {
      expect(a.estimated_ler.min, a.id).toBeLessThanOrEqual(a.estimated_ler.max);
      expect(a.estimated_ler.min, a.id).toBeGreaterThanOrEqual(0.8);
      expect(a.estimated_ler.max, a.id).toBeLessThanOrEqual(1.6);
    }
  });

  it("n'emploie pas de formulation promotionnelle dans les raisons", () => {
    const interdits = /sécurisant|idéal|zéro désherbage|massive|excellente|très résiliente/i;
    for (const a of catalogue) {
      for (const r of a.reasons) expect(r, a.id).not.toMatch(interdits);
    }
  });
});
