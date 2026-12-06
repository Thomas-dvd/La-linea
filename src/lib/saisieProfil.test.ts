// Tests unitaires de lib/saisieProfil.
import { describe, expect, it } from "vitest";
import { lireSaisie } from "./saisieProfil";

describe("saisie d'une valeur du profil", () => {
  it("garde la valeur d'origine si le champ est vide ou illisible", () => {
    expect(lireSaisie("", 6.5, 3, 10)).toBe(6.5);
    expect(lireSaisie("   ", null)).toBeNull();
    expect(lireSaisie("abc", 6.5, 3, 10)).toBe(6.5);
  });

  it("lit la virgule et les espaces des milliers", () => {
    expect(lireSaisie("6,8", null, 3, 10)).toBeCloseTo(6.8, 10);
    expect(lireSaisie("1 250", null, 0, 5000)).toBe(1250);
  });

  it("ramène une valeur absurde dans les bornes", () => {
    expect(lireSaisie("50", 6.5, 3, 10)).toBe(10);
    expect(lireSaisie("150", 20, 0, 100)).toBe(100);
    expect(lireSaisie("-30", 700, 0, 5000)).toBe(0);
    expect(lireSaisie("1e400", 700, 0, 5000)).toBe(700);
  });
});
