// Tests unitaires de lib/parcellesSauvees.
import { describe, expect, it } from "vitest";
import { lireParcellesSauvees } from "./parcellesSauvees";

const ok = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  label: "Blé tendre",
  surfaceHa: 8.2,
  source: "RPG 2024",
  lon: 1.55,
  lat: 48.35,
  feature: {
    type: "Feature",
    properties: { id_parcel: id, surf_parc: 8.2, code_cultu: "BTH", code_group: "1" },
    geometry: { type: "Polygon", coordinates: [[[1, 1], [2, 1], [2, 2], [1, 1]]] },
  },
  ...extra,
});

describe("lecture des parcelles sauvegardées", () => {
  it("résiste à un texte illisible ou à un autre type", () => {
    expect(lireParcellesSauvees(null)).toEqual([]);
    expect(lireParcellesSauvees("{pas du json")).toEqual([]);
    expect(lireParcellesSauvees('{"a":1}')).toEqual([]);
    expect(lireParcellesSauvees("null")).toEqual([]);
  });

  it("écarte les entrées incomplètes (surface manquante, libellé absent, géométrie vide)", () => {
    const brut = JSON.stringify([
      ok("A"),
      ok("B", { surfaceHa: undefined }),
      ok("C", { surfaceHa: "8" }),
      ok("D", { label: 12 }),
      ok("E", { feature: { type: "Feature", properties: {}, geometry: null } }),
      ok("F", { lat: null }),
      null,
      "texte",
    ]);
    expect(lireParcellesSauvees(brut).map((p) => p.id)).toEqual(["A"]);
  });

  it("supprime les doublons d'identifiant", () => {
    const brut = JSON.stringify([ok("A"), ok("A", { label: "copie" }), ok("B")]);
    const res = lireParcellesSauvees(brut);
    expect(res.map((p) => p.id)).toEqual(["A", "B"]);
    expect(res[0].label).toBe("Blé tendre");
  });
});
