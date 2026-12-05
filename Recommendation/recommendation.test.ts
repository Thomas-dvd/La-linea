import { describe, expect, it } from "vitest";
import { ecocropTrapScore, PLANTS, recommendCrops, scorePlant, type ParcelProfile } from "./index";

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
        monthly_mean_c: [],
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

describe("Recommendation engine (Programme 2)", () => {
  it("computes EcoCrop trapezoidal suitability accurately", () => {
    const range = { abs_min: 5.0, opt_min: 6.0, opt_max: 7.5, abs_max: 8.5 };
    expect(ecocropTrapScore(6.8, range)).toBe(100);
    expect(ecocropTrapScore(5.5, range)).toBe(50);
    expect(ecocropTrapScore(4.2, range)).toBe(0);
    expect(ecocropTrapScore(9.0, range)).toBe(0);
  });

  it("handles null fields gracefully without NaN", () => {
    const sparse = makeProfile({
      soil: {
        ph: null,
        texture: { clay_pct: null, silt_pct: null, sand_pct: null, texture_class: null },
        drainage: { class: null, available_water_capacity_mm: null, hydromorphic: null },
        depth_and_stoniness: { useful_depth_cm: null, coarse_fragments_pct: null },
        fertility: {
          organic_matter_pct: null,
          organic_carbon_g_kg: null,
          nitrogen_g_kg: null,
          phosphorus_mg_kg: null,
          potassium_mg_kg: null,
          cec_cmol_kg: null,
        },
        salinity_and_limestone: { salinity_ds_m: null, active_limestone_pct: null },
        compaction: { bulk_density_g_cm3: null },
      },
    });
    const res = recommendCrops(sparse);
    expect(res.top_crops.length).toBeGreaterThan(0);
    expect(res.top_associations.length).toBe(3);
    for (const c of res.top_crops) expect(Number.isNaN(c.score)).toBe(false);
    for (const a of res.top_associations) expect(Number.isNaN(a.score)).toBe(false);
  });

  it("penalizes Poaceae when previous crop was wheat", () => {
    const profile = makeProfile();
    const wheat = PLANTS.find((p) => p.id === "ble_tendre")!;
    const faba = PLANTS.find((p) => p.id === "feverole")!;
    const wheatScore = scorePlant(wheat, profile);
    const fabaScore = scorePlant(faba, profile);
    expect(wheatScore.subscores.rotation).toBeLessThan(fabaScore.subscores.rotation);
    expect(wheatScore.warnings.some((w) => w.includes("Même famille"))).toBe(true);
  });

  it("differentiates maraichage objective from rendement", () => {
    const profile = makeProfile();
    const resField = recommendCrops(profile, "rendement");
    const resGarden = recommendCrops(profile, "maraichage");
    expect(resGarden.top_associations[0].id).not.toBe(resField.top_associations[0].id);
  });
});
