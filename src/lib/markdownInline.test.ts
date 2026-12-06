// Tests unitaires de lib/markdownInline.
import { describe, expect, it } from "vitest";
import { decouperInline, decouperItalique } from "./markdownInline";
import { DOC_SECTIONS } from "./docSections";
import { parseCoordinates } from "./data/geocode";

describe("decouperInline (documentation)", () => {
  it("gras, italique et lien d'une phrase réelle du dossier", () => {
    const ligne =
      "Cette trajectoire a provoqué un **découplage fonctionnel et spatial** entre productions végétales et animales " +
      "([Lemaire *et al.*, 2014](https://doi.org/10.1016/j.agee.2013.08.009)) :";
    expect(decouperInline(ligne)).toEqual([
      { type: "texte", texte: "Cette trajectoire a provoqué un " },
      { type: "gras", texte: "découplage fonctionnel et spatial" },
      { type: "texte", texte: " entre productions végétales et animales (" },
      { type: "lien", texte: "Lemaire *et al.*, 2014", url: "https://doi.org/10.1016/j.agee.2013.08.009" },
      { type: "texte", texte: ") :" },
    ]);
    // Le texte du lien garde son italique
    expect(decouperItalique("Lemaire *et al.*, 2014")).toEqual([
      { type: "texte", texte: "Lemaire " },
      { type: "italique", texte: "et al." },
      { type: "texte", texte: ", 2014" },
    ]);
  });

  it("gras-italique *** du dossier : même découpage qu'avant", () => {
    expect(decouperInline("ou ***Integrated Crop-Livestock Systems* (ICLS)**, consiste à **recoupler les cycles**")).toEqual([
      { type: "texte", texte: "ou **" },
      { type: "italique", texte: "Integrated Crop-Livestock Systems" },
      { type: "texte", texte: " (ICLS)" },
      { type: "gras", texte: ", consiste à " },
      { type: "texte", texte: "recoupler les cycles**" },
    ]);
  });

  it("étoile orpheline autour d'un lien : le lien reste un lien", () => {
    expect(decouperInline("*Terme* ([Martin *et al.*, 2016](https://doi.org/10.1007/x)).")).toEqual([
      { type: "italique", texte: "Terme" },
      { type: "texte", texte: " (" },
      { type: "lien", texte: "Martin *et al.*, 2016", url: "https://doi.org/10.1007/x" },
      { type: "texte", texte: ")." },
    ]);
  });

  it("liens mal formés laissés en texte", () => {
    expect(decouperInline("[a](ftp://x) [](https://x) [b](https://) [c](https://a b)")).toEqual([
      { type: "texte", texte: "[a](ftp://x) [](https://x) [b](https://) [c](https://a b)" },
    ]);
  });

  it("emphase vide ou coupée par un retour à la ligne laissée en texte", () => {
    for (const t of ["**", "a ** b", "*a\nb*", "**a\nb**"]) expect(decouperInline(t)).toEqual([{ type: "texte", texte: t }]);
  });

  it("temps linéaire sur des lignes pathologiques", () => {
    const debut = performance.now();
    decouperInline("[".repeat(100_000) + "](http://" + "a".repeat(100_000));
    decouperInline("**a".repeat(100_000));
    decouperItalique("*" + "a".repeat(200_000));
    expect(performance.now() - debut).toBeLessThan(1000);
  });
});

describe("sections du dossier", () => {
  it("découpage inchangé : sections et enjeux, sans séparateurs ---", () => {
    expect(DOC_SECTIONS.map((s) => [s.id, s.shortLabel, s.markdown.length])).toEqual([
      ["sec-1", "Introduction", 4112],
      ["sec-2", "Cadre & typologie", 4865],
      ["enjeu-1", "Enjeu agronomique", 4441],
      ["enjeu-2", "Enjeu zootechnique", 3910],
      ["enjeu-3", "Enjeu économique", 4072],
      ["enjeu-4", "Enjeu environnemental", 4401],
      ["enjeu-5", "Enjeu organisationnel", 3092],
      ["enjeu-6", "Enjeu territorial", 3847],
    ]);
    for (const s of DOC_SECTIONS) {
      expect(s.title).not.toMatch(/^\d+\./);
      expect(s.markdown.split("\n").some((l) => l.trim() === "---")).toBe(false);
    }
  });
});

describe("parseCoordinates", () => {
  it.each([
    ["43.33, 1.96", { lat: 43.33, lon: 1.96 }],
    ["43.33 1.96", { lat: 43.33, lon: 1.96 }],
    ["43,33 ; 1,96", { lat: 43.33, lon: 1.96 }],
    ["43,33, 1,96", { lat: 43.33, lon: 1.96 }],
    ["43,1", { lat: 43, lon: 1 }],
    ["-12.5\t-45", { lat: -12.5, lon: -45 }],
  ])("%s", (saisie, attendu) => {
    expect(parseCoordinates(saisie)).toEqual(attendu);
  });

  it.each(["Toulouse", "43.33", "95 10", "43.33,,1.96", "43.33 , , 1.96"])("refuse %s", (saisie) => {
    expect(parseCoordinates(saisie)).toBeNull();
  });
});
