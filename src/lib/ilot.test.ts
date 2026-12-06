// Tests unitaires de lib/ilot.
import { describe, expect, it } from "vitest";
import type { RpgFeature } from "./data/rpg";
import { combinerParcelles } from "./ilot";
import { areaHa, surfaceParcelleHa } from "./geo";

const carre = (id: string, x: number, surf: number): RpgFeature => ({
  type: "Feature",
  geometry: {
    type: "Polygon",
    coordinates: [[[x, 48], [x + 0.01, 48], [x + 0.01, 48.01], [x, 48.01], [x, 48]]],
  },
  properties: { id_parcel: id, surf_parc: surf, code_cultu: "BTH", code_group: "1" },
});

describe("surfaceParcelleHa", () => {
  it("prend la surface déclarée, sinon celle du tracé", () => {
    expect(surfaceParcelleHa(carre("a", 1.5, 4.2))).toBeCloseTo(4.2, 10);
    const trace = carre("b", 1.5, 0);
    expect(surfaceParcelleHa(trace)).toBeCloseTo(areaHa(trace.geometry), 6);
    expect(surfaceParcelleHa(trace)).toBeGreaterThan(50);
  });
});

describe("combinerParcelles", () => {
  it("renvoie null sans parcelle et la parcelle seule telle quelle", () => {
    expect(combinerParcelles([])).toBeNull();
    const p = carre("a", 1.5, 3);
    expect(combinerParcelles([p])).toBe(p);
  });

  it("réunit un îlot en MultiPolygon et additionne les surfaces", () => {
    const ilot = combinerParcelles([carre("a", 1.5, 3.333), carre("b", 1.6, 2)])!;
    expect(ilot.geometry.type).toBe("MultiPolygon");
    expect(ilot.geometry.coordinates).toHaveLength(2);
    expect(ilot.properties.id_parcel).toBe("a+b");
    expect(ilot.properties.surf_parc).toBeCloseTo(5.33, 10);
    expect(ilot.properties.source).toBe("Îlot de 2 parcelles");
  });
});
