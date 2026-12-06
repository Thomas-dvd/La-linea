// Tests de la carte de recommandation : onglets des associations.
import { describe, expect, it } from "vitest";
import type { AssociationRecommendation } from "../../Recommendation";
import { ongletsAssociations } from "./RecommendationCard";

// Le moteur propose jusqu'à 9 associations
const neuf = Array.from({ length: 9 }, (_, i) => ({ id: `a${i}` }) as AssociationRecommendation);

describe("ongletsAssociations", () => {
  it("montre les 4 premières, sans sélection tant que rien n'est choisi", () => {
    const o = ongletsAssociations(neuf, false, null);
    expect(o.visibles.map((a) => a.id)).toEqual(["a0", "a1", "a2", "a3"]);
    expect(o.selection).toBeNull();
  });

  it("déplie jusqu'à la neuvième association (elle n'était jamais affichée)", () => {
    expect(ongletsAssociations(neuf, true, null).visibles).toHaveLength(9);
  });

  it("garde visible une association choisie au-delà des quatre premières", () => {
    const o = ongletsAssociations(neuf, false, "a8");
    expect(o.deplie).toBe(true);
    expect(o.selection?.id).toBe("a8");
    expect(o.visibles.at(-1)?.id).toBe("a8");
  });

  it("ignore une association choisie qui n'est plus proposée", () => {
    const o = ongletsAssociations(neuf, false, "disparue");
    expect(o.index).toBe(-1);
    expect(o.selection).toBeNull();
  });

  it("supporte une liste vide", () => {
    const o = ongletsAssociations([], false, "a0");
    expect(o.visibles).toEqual([]);
    expect(o.selection).toBeNull();
  });
});
