// Tests unitaires de lib/format.
import { describe, expect, it } from "vitest";
import { arrondi, nombreFr, signeFr } from "./format";
import { eur, fmt } from "./geo";

// Espaces insécables de toLocaleString remplacées pour comparer simplement
const n = (s: string) => s.replace(/[  ]/g, " ");

describe("formatage des nombres", () => {
  it("n'affiche jamais « -0 »", () => {
    expect(arrondi(-0.3)).toBe(0);
    expect(Object.is(arrondi(-0.3), -0)).toBe(false);
    expect(nombreFr(-0.3)).toBe("0");
    expect(fmt(-0.04, 1)).toBe("0,0");
    expect(n(eur(-0.4))).toBe("0 €");
  });

  it("remplace NaN et Infinity par la valeur de repli", () => {
    expect(nombreFr(Number.NaN)).toBe("n.d.");
    expect(nombreFr(Infinity, 0, "0")).toBe("0");
    expect(fmt(Infinity)).toBe("n.d.");
    expect(eur(-Infinity)).toBe("n.d.");
    expect(fmt(null)).toBe("n.d.");
  });

  it("garde le format français", () => {
    expect(n(nombreFr(1234.56, 1))).toBe("1 234,6");
    expect(fmt(3.2, 1)).toBe("3,2");
  });

  it("donne le signe de la valeur arrondie", () => {
    expect(signeFr(-0.3)).toBe("+");
    expect(signeFr(-0.6)).toBe("−");
    expect(signeFr(12)).toBe("+");
    expect(signeFr(Number.NaN)).toBe("+");
  });
});
