import { describe, expect, it } from "vitest";
import { pertePct, phraseSecheresse, seul } from "./secheresse";

describe("phraseSecheresse", () => {
  const base = { annee: "Année très sèche", normaleMixte: 122, normaleMono: 100, reference: "Blé tendre" };

  it("dit que les espèces compensent seulement si le mélange perd moins que la culture seule", () => {
    expect(pertePct(80, 122)).toBeLessThan(pertePct(54, 100));
    expect(phraseSecheresse({ ...base, mixte: 80, mono: 54 })).toContain("compensent en partie les autres");
  });

  it("ne dit pas que le mélange tient mieux quand il perd plus (cas Bersée : −47 % contre −46 %)", () => {
    const p = phraseSecheresse({ ...base, mixte: 65, mono: 54 });
    expect(p).not.toContain("compensent");
    expect(p).toContain("reste au-dessus grâce au rendement combiné, mais perd davantage en année sèche");
    expect(p).toContain("−47 % contre −46 %");
  });

  it("à perte égale, pas de compensation non plus : « perd autant »", () => {
    expect(pertePct(61, 122)).toBe(pertePct(50, 100));
    const p = phraseSecheresse({ ...base, mixte: 61, mono: 50 });
    expect(p).not.toContain("compensent");
    expect(p).toContain("mais perd autant en année sèche");
  });

  it("mélange en dessous de la culture seule : ni compensation ni « reste au-dessus »", () => {
    const p = phraseSecheresse({ ...base, normaleMixte: 100, mixte: 40, mono: 54 });
    expect(p).not.toContain("compensent");
    expect(p).not.toContain("au-dessus");
  });

  it("accorde « seul » avec la culture de référence", () => {
    expect(seul("Orge")).toBe("seule");
    expect(seul("Blé tendre")).toBe("seul");
    expect(phraseSecheresse({ ...base, reference: "Orge", mixte: 65, mono: 54 })).toContain("pour orge seule");
  });
});
