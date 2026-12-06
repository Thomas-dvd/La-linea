import { estCouvert } from "./implantation";
import { describe, expect, it } from "vitest";
import { recommendCrops, type ParcelProfile } from "../../Recommendation";
import { decision, economie, exploitation, resilience } from "./decision";

function makeProfile(overrides: Partial<ParcelProfile> = {}): ParcelProfile {
  return {
    parcel: {
      id_parc: "TEST_1",
      lat: 48.35,
      lon: 1.55,
      surface_ha: 5.2,
      surface_m2: 52000,
      commune_insee: "28001",
      bio: false,
    },
    soil: {
      ph: 6.8,
      texture: { clay_pct: 22, silt_pct: 48, sand_pct: 30, texture_class: "Limon équilibré" },
      drainage: { class: "modere", available_water_capacity_mm: 140, hydromorphic: false },
      depth_and_stoniness: { useful_depth_cm: null, coarse_fragments_pct: 5 },
      fertility: {
        organic_matter_pct: 2.8,
        organic_carbon_g_kg: 16,
        nitrogen_g_kg: 1.5,
        phosphorus_mg_kg: null,
        potassium_mg_kg: null,
        cec_cmol_kg: 15,
      },
      salinity_and_limestone: { salinity_ds_m: null, active_limestone_pct: null },
      compaction: { bulk_density_g_cm3: 1.35 },
    },
    climate: {
      temperatures: {
        annual_mean_c: 11.5,
        min_extreme_c: null,
        max_extreme_c: null,
        growing_degree_days_base10: 1200,
        gdd_winter_crops: 2800,
        heat_days_per_year: 5,
        monthly_mean_c: [4.2, 5.1, 8.2, 11.0, 14.8, 18.2, 20.5, 20.3, 16.9, 12.6, 7.8, 4.9],
      },
      frost: {
        last_spring_frost_mm_dd: "04-10",
        first_autumn_frost_mm_dd: "11-05",
        frost_free_days: 209,
        frost_days_per_year: 38,
      },
      precipitation: {
        annual_mm: 680,
        heavy_rain_days_per_year: 1,
        rain_variability: 0.18,
        seasonal_mm: { spring: 170, summer: 140, autumn: 190, winter: 180 },
        monthly_mm: [],
      },
      evapotranspiration: {
        annual_etp_mm: 760,
        water_balance_mm: -80,
        summer_deficit_mm: 160,
        drought_events_per_year: null,
        max_consecutive_dry_days: null,
      },
      sunshine: {
        annual_hours: 1850,
        solar_radiation_mj_m2_day: null,
        photoperiod_min_winter_hours: 8.2,
        photoperiod_max_summer_hours: 16.0,
      },
      wind: { mean_speed_kmh: null, max_gust_kmh: null, dominant_direction_deg: null },
    },
    relief_and_environment: {
      altitude_m: 140,
      slope_pct: 1.5,
      aspect_deg: 180,
      hedgerows_present: null,
      shade_level: null,
      windbreak_present: null,
      wetland_proximity: null,
    },
    history: {
      previous_crop: { year: 2024, code_cultu: "BTH", label: "Blé tendre", botanical_family: "Poaceae", catch_crops: [] },
      rotation_history: [{ year: 2024, code_cultu: "BTH", label: "Blé tendre" }],
      local_sanitary_pressures: { pests: [], diseases: [] },
    },
    metadata: {
      generated_at: "2026-12-05T18:00:00Z",
      sources: { soil: "SoilGrids", climate: "Open-Meteo", relief: "IGN", history: "RPG" },
    },
    ...overrides,
  };
}


// Climat de Beauce : pluies mensuelles et ETP renseignées
const beauce = makeProfile({
  climate: {
    ...makeProfile().climate,
    precipitation: {
      ...makeProfile().climate.precipitation,
      monthly_mm: [50, 45, 48, 52, 62, 55, 58, 50, 52, 62, 58, 58],
    },
  },
});

describe("Aide à la décision", () => {
  const result = recommendCrops(beauce);
  const assoc = result.top_associations[0];

  it("chiffre le gain de marge et l'azote évité", () => {
    const eco = economie(assoc);
    expect(eco.margeMixteHa).toBeGreaterThan(0);
    expect(eco.co2eEviteKgHa).toBe(Math.round(eco.azoteEviteKgHa * 5.9));
  });

  it("fait perdre plus de rendement à la monoculture qu'à l'association en année sèche", () => {
    const res = resilience(beauce, assoc)!;
    expect(res).not.toBeNull();
    const [normale, , tresSeche] = res.annees;
    expect(normale.mono).toBe(100);
    expect(tresSeche.mono).toBeLessThanOrEqual(normale.mono);
    expect(tresSeche.mixte).toBeGreaterThan(tresSeche.mono);
    // L'association perd une part plus faible de son rendement que la monoculture
    expect(1 - tresSeche.mixte / normale.mixte).toBeLessThanOrEqual(1 - tresSeche.mono / normale.mono);
  });

  it("rend un verdict argumenté", () => {
    const eco = economie(assoc);
    const d = decision(assoc, eco, resilience(beauce, assoc), 20);
    expect(["recommande", "tester", "deconseille"]).toContain(d.verdict);
    expect(d.pour.length).toBeGreaterThan(0);
    expect(d.questions.length).toBeGreaterThan(0);
  });

  it("fait monter les aides avec la part de la ferme en culture mixte", () => {
    // un mélange récolté : un couvert, lui, coûte ses semences et son « gain » baisse avec la surface
    const recolte = result.top_associations.find((a) => !estCouvert(a)) ?? assoc;
    const p5 = exploitation(recolte, 150, 0.05);
    const p20 = exploitation(recolte, 150, 0.2);
    expect(p20.surfaceHa).toBeCloseTo(30);
    expect(p20.gainMargeEur).toBeGreaterThanOrEqual(p5.gainMargeEur);
    expect(p20.points).toBeGreaterThanOrEqual(p5.points);
  });
});

describe("Couvert non récolté", () => {
  const couvert = recommendCrops(beauce).top_associations.find((a) => /mellif/i.test(a.name));
  it.runIf(!!couvert)("ne compte ni récolte ni azote évité, seulement le coût des semences", () => {
    const eco = economie(couvert!, undefined, beauce);
    expect(eco.gainHa).toBeLessThan(0);
    expect(eco.azoteEviteKgHa).toBe(0);
    expect(eco.rendementQha).toBeNull();
    const dec = decision(couvert!, eco, null, 10);
    expect(dec.phrase).toMatch(/non récolté/);
  });
});

describe("Cas limites", () => {
  const ASSOCIATIONS_RECO = recommendCrops(beauce).top_associations;
  const couvert = ASSOCIATIONS_RECO.find((a) => estCouvert(a));
  it.runIf(!!couvert)("un couvert sans profil coûte ses semences, sans azote évité", () => {
    const eco = economie(couvert!);
    expect(eco.gainHa).toBeLessThan(0);
    expect(eco.azoteEviteKgHa).toBe(0);
  });
  it("rien n'est compté sur une ferme sans surface", () => {
    const p = exploitation(ASSOCIATIONS_RECO[0], 0, 0.2);
    expect(p).toMatchObject({ surfaceHa: 0, gainMargeEur: 0, aidesEur: 0, points: 0 });
  });
});
