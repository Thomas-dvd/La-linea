/**
 * Relecture de la PR #48 : historique RPG lu par la rotation et par la référence « culture en place ».
 */
import { describe, expect, it } from "vitest";
import { cropLabel } from "../src/lib/data/rpg";
import { estimateCurrentCropEconomics } from "./economics";
import { PROFILE_NORD_PEVELE } from "./fixtures.nord-sud";
import { rotationReturnPenalty, speciesHistoryFromProfile, speciesIdFromCrop } from "./rotation";
import type { ParcelProfile } from "./types";

type Ligne = { year: number; code_cultu: string };

function avecHistorique(lignes: Ligne[], fallback = false): ParcelProfile {
  const rows = lignes.map((l) => ({ ...l, label: cropLabel(l.code_cultu) }));
  return {
    ...PROFILE_NORD_PEVELE,
    history: {
      previous_crop: { ...rows[0], botanical_family: null, catch_crops: [] },
      rotation_history: rows,
      local_sanitary_pressures: { pests: [], diseases: [] },
    },
    metadata: {
      ...PROFILE_NORD_PEVELE.metadata,
      ...(fallback ? { fallback_sources: ["history"] } : {}),
    },
  } as unknown as ParcelProfile;
}

describe("historique RPG pour la rotation", () => {
  it("ne confond pas prairie permanente (PPH) ni plante à parfum (PPP) avec du pois", () => {
    expect(speciesIdFromCrop("PPH", cropLabel("PPH"))).toBeNull();
    expect(speciesIdFromCrop("PPP", cropLabel("PPP"))).toBeNull();
    const apresPrairie = avecHistorique([{ year: 2024, code_cultu: "PPH" }]);
    expect(rotationReturnPenalty(["orge", "pois"], apresPrairie).penalty).toBe(0);
  });

  it("reconnaît les codes RPG du pois et du triticale", () => {
    expect(speciesIdFromCrop("PHI", null)).toBe("pois");
    expect(speciesIdFromCrop("PPR", null)).toBe("pois");
    expect(speciesIdFromCrop("TTH", null)).toBe("triticale");
    expect(speciesIdFromCrop("TTP", null)).toBe("triticale");
  });

  it("garde l'écart réel en années quand un millésime RPG manque", () => {
    // 2023 n'a pas répondu : le colza de 2022 est à 3 campagnes, pas à 2
    const p = avecHistorique([
      { year: 2024, code_cultu: "BTH" },
      { year: 2022, code_cultu: "CZH" },
    ]);
    expect(speciesHistoryFromProfile(p)).toEqual([["ble_tendre"], [], ["colza"]]);
    expect(rotationReturnPenalty(["colza"], p).penalty).toBe(0);
  });

  it("n'utilise pas l'historique de démonstration (RPG non obtenu)", () => {
    const p = avecHistorique(
      [
        { year: 2024, code_cultu: "BTH" },
        { year: 2023, code_cultu: "CZH" },
        { year: 2022, code_cultu: "ORH" },
      ],
      true,
    );
    expect(speciesHistoryFromProfile(p)).toEqual([]);
    expect(rotationReturnPenalty(["ble_tendre", "feverole"], p).penalty).toBe(0);
    expect(estimateCurrentCropEconomics(p)).toBeNull();
  });
});
