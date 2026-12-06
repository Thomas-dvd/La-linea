// Tests de la barre de recherche : validité d'un lieu saisi.
import { describe, expect, it } from "vitest";
import type { GeocodeResult } from "../lib/data/geocode";
import { lieuValide } from "./BarreRecherche";

const paris = { label: "Paris", context: "75", lon: 2.35, lat: 48.85 } as GeocodeResult;

describe("lieuValide", () => {
  it("prend la première suggestion quand elle répond au texte validé", () => {
    expect(lieuValide(" Paris ", { pour: "Paris", lieux: [paris] })).toBe(paris);
  });

  it("n'utilise pas les suggestions d'une saisie précédente", () => {
    // « Paris » tapé, suggestions reçues, puis « Lyon » validé avant les nouvelles suggestions
    expect(lieuValide("Lyon", { pour: "Paris", lieux: [paris] })).toBeNull();
  });

  it("renvoie null sans suggestion", () => {
    expect(lieuValide("Paris", { pour: "Paris", lieux: [] })).toBeNull();
  });
});
