import { describe, expect, it } from "vitest";
import {
  agresteRegionalFactor,
  AZOTE_BAISSE_MAX,
  estimateAssociationEconomics,
  estimateCurrentCropEconomics,
  PART_AZOTE_POSTE_ENGRAIS,
  PHYTOS_BAISSE_MAX,
  regionNuts2Parcelle,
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

describe("zones économiques Agreste : une ville par région", () => {
  // centre de la commune (geo.api.gouv.fr), code INSEE, ancienne région NUTS 2, libellé attendu, ratio blé
  const VILLES: [string, number, number, string, string, RegExp, number][] = [
    ["Lille", 50.631, 3.047, "59350", "FRE1", /Hauts-de-France/, 1.25],
    ["Amiens", 49.899, 2.285, "80021", "FRE2", /Hauts-de-France/, 1.18],
    ["Rouen", 49.441, 1.091, "76540", "FRD2", /Normandie/, 1.2],
    ["Caen", 49.185, -0.372, "14118", "FRD1", /Normandie/, 1.08],
    ["Rennes", 48.116, -1.688, "35238", "FRH0", /Bretagne/, 1.03],
    ["Nantes", 47.238, -1.56, "44109", "FRG0", /Pays de la Loire/, 0.96],
    ["La Roche-sur-Yon", 46.666, -1.416, "85191", "FRG0", /Pays de la Loire/, 0.96],
    ["Poitiers", 46.585, 0.371, "86194", "FRI3", /Nouvelle-Aquitaine/, 0.87],
    ["Bordeaux", 44.862, -0.585, "33063", "FRI1", /Nouvelle-Aquitaine/, 0.79],
    ["Toulouse", 43.601, 1.433, "31555", "FRJ2", /Occitanie/, 0.71],
    ["Montpellier", 43.61, 3.874, "34172", "FRJ1", /Occitanie/, 0.6],
    ["Marseille", 43.28, 5.381, "13055", "FRL0", /Provence-Alpes-Côte d'Azur/, 0.49],
    ["Lyon", 45.758, 4.835, "69123", "FRK2", /Auvergne-Rhône-Alpes/, 0.85],
    ["Clermont-Ferrand", 45.787, 3.113, "63113", "FRK1", /Auvergne-Rhône-Alpes/, 0.79],
    ["Dijon", 47.332, 5.032, "21231", "FRC1", /Bourgogne-Franche-Comté/, 0.86],
    ["Strasbourg", 48.569, 7.762, "67482", "FRF1", /Grand Est/, 1.05],
    ["Metz", 49.105, 6.196, "57463", "FRF3", /Grand Est/, 0.9],
    ["Reims", 49.254, 4.055, "51454", "FRF2", /Grand Est/, 1.08],
    ["Orléans", 47.873, 1.912, "45234", "FRB0", /Centre-Val de Loire/, 0.97],
    ["Paris", 48.859, 2.347, "75056", "FR10", /Île-de-France/, 1.12],
    ["Limoges", 45.857, 1.226, "87085", "FRI2", /Nouvelle-Aquitaine/, 0.69],
    ["Besançon", 47.26, 6.012, "25056", "FRC2", /Bourgogne-Franche-Comté/, 0.9],
    ["Ajaccio", 41.923, 8.706, "2A004", "FRM0", /Corse/, 0.78],
  ];
  const base = profil(null);
  const parcelle = (lat: number, lon: number, commune_insee: string | null): ParcelProfile => ({
    ...base,
    parcel: { ...base.parcel, lat, lon, commune_insee },
    relief_and_environment: { ...base.relief_and_environment, altitude_m: 100 },
  });

  it.each(VILLES)("%s : bonne région par les coordonnées et par le code INSEE", (_n, lat, lon, insee, nuts, label, ble) => {
    for (const p of [parcelle(lat, lon, null), parcelle(lat, lon, insee)]) {
      expect(regionNuts2Parcelle(p)).toBe(nuts);
      const z = agresteRegionalFactor(p);
      expect(z.zoneLabel).toMatch(label);
      expect(z.factor).toBe(ble);
    }
  });

  it("le code INSEE prime sur les coordonnées", () => {
    // coordonnées de Lille, commune de La Roche-sur-Yon
    expect(regionNuts2Parcelle(parcelle(50.631, 3.047, "85191"))).toBe("FRG0");
  });

  it("parcelle de Vendée (46,6 N ; 1,3 W) : Pays de la Loire et non plus Centre-Est", () => {
    const z = agresteRegionalFactor(parcelle(46.6, -1.3, null));
    expect(z.zoneLabel).toBe("Agreste · Pays de la Loire");
    expect(z.factor).toBe(0.96);
  });

  it("hors de la métropole : moyenne nationale", () => {
    expect(regionNuts2Parcelle(parcelle(16.25, -61.55, "97105"))).toBeNull();
    expect(regionNuts2Parcelle(parcelle(16.25, -61.55, null))).toBeNull();
    expect(agresteRegionalFactor(parcelle(16.25, -61.55, null))).toEqual({ factor: 1, zoneLabel: "Agreste · Moyenne nationale" });
  });

  it("au-dessus de 500 m, la zone de montagne prime sur la région", () => {
    const p = parcelle(45.787, 3.113, "63113");
    const montagne = { ...p, relief_and_environment: { ...p.relief_and_environment, altitude_m: 900 } };
    expect(agresteRegionalFactor(montagne).zoneLabel).toMatch(/montagne/);
  });
});
