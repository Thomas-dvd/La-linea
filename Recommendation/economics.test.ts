import { describe, expect, it } from "vitest";
import {
  AZOTE_BAISSE_MAX,
  estimateAssociationEconomics,
  estimateCurrentCropEconomics,
  PART_AZOTE_POSTE_ENGRAIS,
  PHYTOS_BAISSE_MAX,
  specPourBilanHydrique,
} from "./economics";
import { PLANTS } from "./matcher";
import type { AssociationRecommendation, ParcelProfile } from "./types";

/** Parcelle de limon du Santerre (démo 2) : pluie mensuelle renseignée pour le bilan hydrique. */
function profil(code: string | null, year = 2024): ParcelProfile {
  return {
    parcel: { id_parc: "T", lat: 49.88, lon: 2.83, surface_ha: 11, surface_m2: 110000, commune_insee: "80001", bio: false },
    soil: {
      ph: 7,
      texture: { clay_pct: 18, silt_pct: 67, sand_pct: 15, texture_class: "Limon" },
      drainage: { class: "modere", available_water_capacity_mm: 180, hydromorphic: false },
      depth_and_stoniness: { useful_depth_cm: null, coarse_fragments_pct: 2 },
      fertility: {
        organic_matter_pct: 2,
        organic_carbon_g_kg: 12,
        nitrogen_g_kg: 1.2,
        phosphorus_mg_kg: null,
        potassium_mg_kg: null,
        cec_cmol_kg: 12,
      },
      salinity_and_limestone: { salinity_ds_m: null, active_limestone_pct: null },
      compaction: { bulk_density_g_cm3: 1.35 },
    },
    climate: {
      temperatures: {
        annual_mean_c: 11,
        min_extreme_c: null,
        max_extreme_c: null,
        growing_degree_days_base10: 1150,
        gdd_winter_crops: 2700,
        heat_days_per_year: 4,
        monthly_mean_c: [4, 5, 7.5, 10, 13.5, 16.5, 18.5, 18.5, 15.5, 11.5, 7, 4.5],
      },
      frost: {
        last_spring_frost_mm_dd: "04-10",
        first_autumn_frost_mm_dd: "11-01",
        frost_free_days: 200,
        frost_days_per_year: 40,
      },
      precipitation: {
        annual_mm: 640,
        heavy_rain_days_per_year: 1,
        rain_variability: 0.18,
        seasonal_mm: { spring: 145, summer: 130, autumn: 185, winter: 180 },
        monthly_mm: [60, 50, 50, 45, 55, 40, 40, 50, 50, 65, 70, 65],
      },
      evapotranspiration: {
        annual_etp_mm: 720,
        water_balance_mm: -80,
        summer_deficit_mm: 150,
        drought_events_per_year: null,
        max_consecutive_dry_days: null,
      },
      sunshine: {
        annual_hours: 1650,
        solar_radiation_mj_m2_day: null,
        photoperiod_min_winter_hours: 8,
        photoperiod_max_summer_hours: 16.3,
      },
      wind: { mean_speed_kmh: null, max_gust_kmh: null, dominant_direction_deg: null },
    },
    relief_and_environment: {
      altitude_m: 90,
      slope_pct: 1,
      aspect_deg: 180,
      hedgerows_present: null,
      shade_level: null,
      windbreak_present: null,
      wetland_proximity: null,
    },
    history: {
      previous_crop: code
        ? { year: year ?? 2024, code_cultu: code, label: code, botanical_family: null, catch_crops: [] }
        : { year: null, code_cultu: null, label: null, botanical_family: null, catch_crops: [] },
      rotation_history: [],
      local_sanitary_pressures: { pests: [], diseases: [] },
    },
    metadata: {
      generated_at: "2026-12-06T00:00:00Z",
      sources: { soil: "SoilGrids", climate: "Open-Meteo", relief: "IGN", history: "RPG" },
    },
  };
}

function assoc(
  id: string,
  species: [string, string, string][],
  synergy = { niche_complementarity: 70, nitrogen_facilitation: 100, pest_protection: 100, resilience: 70 },
): AssociationRecommendation {
  return {
    id,
    name: id,
    score: 70,
    estimated_ler: { min: 1.16, max: 1.3 },
    species: species.map(([sid, common_name, role]) => ({ id: sid, common_name, role, individual_score: 70 })),
    synergy_breakdown: synergy,
    layout_suggestion: "Mélange sur le rang",
    calendar: { sowing_months: [10], harvest_months: [7] },
    reasons: [],
    warnings: [],
    sources: [],
  };
}

const ORGE_POIS = assoc("orge_pois", [
  ["orge", "Orge", "céréale principale"],
  ["pois", "Pois", "légumineuse"],
]);
const SEIGLE_VESCE = assoc("seigle_vesce", [
  ["seigle", "Seigle", "céréale"],
  ["vesce", "Vesce commune", "légumineuse grimpante"],
]);

describe("économie : références de rendement", () => {
  it("la vesce grain reste sous la féverole (SAA 21-25 : 25 q/ha) et sous le seigle", () => {
    const econ = estimateAssociationEconomics(SEIGLE_VESCE, profil(null), 1);
    const vesce = econ.speciesBreakdown.find((b) => b.speciesId === "vesce")!;
    const seigle = econ.speciesBreakdown.find((b) => b.speciesId === "seigle")!;
    // 15 q/ha de référence, au plus × 1,05 (facteur sol et relief)
    expect(vesce.pureYieldQha).toBeLessThanOrEqual(15.8);
    expect(vesce.pureYieldQha).toBeLessThan(seigle.pureYieldQha);
  });

  it("la vesce pure reste dans le rapport à la féverole mesuré par Böhm (Thünen 2011-2013) : 0,59 à 1,16", () => {
    const econ = estimateAssociationEconomics(SEIGLE_VESCE, profil(null), 1);
    const vesce = econ.speciesBreakdown.find((b) => b.speciesId === "vesce")!;
    // féverole SAA 21-25 : 25,2 q/ha
    expect(vesce.pureYieldQha / 25.2).toBeGreaterThanOrEqual(0.59);
    expect(vesce.pureYieldQha / 25.2).toBeLessThanOrEqual(1.16);
    // associée, la vesce produit moins que seule
    expect(vesce.mixYieldQha).toBeLessThan(vesce.pureYieldQha);
  });
});

describe("économie : bilan hydrique de la vesce", () => {
  const vesce = PLANTS.find((p) => p.id === "vesce")!;
  const seigle = PLANTS.find((p) => p.id === "seigle")!;
  const ble = PLANTS.find((p) => p.id === "ble_tendre")!;
  const pois = PLANTS.find((p) => p.id === "pois")!;

  it("prolonge le cycle de la vesce jusqu'à la moisson commune", () => {
    expect(specPourBilanHydrique(vesce, seigle)!.harvest_months).toEqual([Math.min(...seigle.harvest_months)]);
  });

  it("ne touche pas une compagne déjà récoltée avec la principale", () => {
    expect(specPourBilanHydrique(pois, ble)).toBe(pois);
    expect(specPourBilanHydrique(seigle, seigle)).toBe(seigle);
  });

  it("la vesce d'un méteil grain n'échappe plus au déficit de juin et juillet", () => {
    const econ = estimateAssociationEconomics(SEIGLE_VESCE, profil(null), 1);
    const v = econ.speciesBreakdown.find((b) => b.speciesId === "vesce")!;
    expect(v.waterRetentionPct).toBeLessThan(100);
  });
});

describe("économie : engrais et phytos", () => {
  it("décompose l'engrais : 166 kg N × 1,25 €/kg = 83 % du poste blé", () => {
    expect(PART_AZOTE_POSTE_ENGRAIS).toBeCloseTo(0.83, 2);
    const econ = estimateAssociationEconomics(ORGE_POIS, profil(null), 1);
    expect(econ.nitrogenReductionPct).toBe(Math.round(AZOTE_BAISSE_MAX * 100));
    expect(econ.fertilizerNitrogenSharePct).toBe(83);
    // la baisse en euros est la baisse d'azote appliquée à la seule part azote
    expect(econ.nSavingRatePct).toBe(Math.round(AZOTE_BAISSE_MAX * PART_AZOTE_POSTE_ENGRAIS * 100));
    expect(econ.nSavingRatePct).toBeLessThan(econ.nitrogenReductionPct!);
  });

  it("plafonne la baisse de phytos à 45 %, milieu de la fourchette DEPHY 40-50 %", () => {
    expect(PHYTOS_BAISSE_MAX).toBe(0.45);
    const econ = estimateAssociationEconomics(ORGE_POIS, profil(null), 1);
    expect(econ.pSavingRatePct).toBeLessThanOrEqual(45);
    expect(econ.pSavingRatePct).toBe(45);
  });
});

describe("économie : référence « Actuel »", () => {
  it("chiffre la betterave en place (démo 2) et l'annonce comme telle", () => {
    const econ = estimateAssociationEconomics(ORGE_POIS, profil("BTN"), 11);
    expect(econ.currentCropReference).not.toBeNull();
    expect(econ.currentCropReference!.speciesId).toBe("betterave_sucriere");
    expect(econ.referenceLabel).toBe("Betterave sucrière (supposée) en place (RPG 2024)");
    expect(econ.reference?.kind).toBe("culture_en_place");
    // 80 t/ha à 35 €/t = 2 800 €/ha de produit
    expect(econ.currentCropReference!.produitEurHa).toBe(2800);
    // charges ARTB 2024 : 364 + 430 + 432 = 1 226 €/ha
    expect(econ.currentCropReference!.chargesEurHa).toBe(1226);
    expect(econ.currentCropReference!.rendementNonAjuste).toBe(true);
    // l'ancienne référence reste disponible
    expect(econ.principalAloneReference?.speciesId).toBe("orge");
    expect(econ.principalAloneReference?.referenceLabel).toBe("Orge en culture pure");
  });

  it("chiffre le blé en place avec le même calcul que la culture seule", () => {
    const econ = estimateAssociationEconomics(ORGE_POIS, profil("BTH"), 1);
    const ble = estimateCurrentCropEconomics(profil("BTH"))!;
    expect(econ.reference).toEqual(ble);
    expect(ble.referenceLabel).toBe("Blé tendre en place (RPG 2024)");
    expect(ble.margeBruteEurHa).toBe(ble.produitEurHa - ble.chargesEurHa);
    expect(ble.rendementNonAjuste).toBe(false);
  });

  it("revient à la principale seule sans culture chiffrable (maïs ensilage, parcelle non déclarée)", () => {
    for (const code of ["MIE", null]) {
      const econ = estimateAssociationEconomics(ORGE_POIS, profil(code), 1);
      expect(econ.currentCropReference).toBeNull();
      expect(econ.reference?.kind).toBe("principale_seule");
      expect(econ.referenceLabel).toBe("Orge en culture pure");
    }
  });

  it("garde les champs existants", () => {
    const econ = estimateAssociationEconomics(ORGE_POIS, profil("BTN"), 1);
    expect(econ.pureBaselineCosts.fertilizerEurHa).toBe(185);
    expect(typeof econ.grossMarginEurHa).toBe("number");
    expect(typeof econ.nSavingRatePct).toBe("number");
  });
});

describe("économie : références vérifiées (sorgho, chanvre, légumineuses)", () => {
  const enPlace = (code: string) => estimateCurrentCropEconomics(profil(code))!;

  it("chanvre : rendement paille Agreste SAA 21-25 (63 q/ha) et non plus 75", () => {
    expect(enPlace("CHV").pureYieldQha).toBeLessThan(75);
  });

  it("sorgho : prix aligné sur la cotation Réussir de décembre 2025 (172 €/t)", () => {
    expect(enPlace("SOG").priceEurPerT).toBe(175);
  });

  it("lentille : charges du guide Terres Inovia 2023 (518 €/ha)", () => {
    const c = enPlace("LEC");
    expect([c.seedsEurHa, c.fertilizerEurHa, c.phytoEurHa]).toEqual([150, 174, 194]);
    expect(c.chargesEurHa).toBe(518);
  });

  it("lupin : charges du guide Terres Inovia 2022 (500 €/ha)", () => {
    expect(enPlace("LDH").chargesEurHa).toBe(500);
  });

  it("pois chiche, pois et féverole : charges dans les fourchettes Terres Inovia", () => {
    const pc = enPlace("PCH").chargesEurHa;
    expect(pc).toBeGreaterThanOrEqual(296);
    expect(pc).toBeLessThanOrEqual(392);
    for (const code of ["PPR", "FVL"]) {
      const c = enPlace(code).chargesEurHa;
      expect(c).toBeGreaterThanOrEqual(300);
      expect(c).toBeLessThanOrEqual(400);
    }
  });
});
