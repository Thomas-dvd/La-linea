import { describe, expect, it } from "vitest";
import { recommendCrops, type ParcelProfile } from "../Recommendation";
import { buildReportPdf } from "./index";
import { contoursExterieurs } from "./generator";

const sampleProfile: ParcelProfile = {
  parcel: {
    id_parc: "RPG_3433279",
    lat: 44.8944,
    lon: -0.1558,
    surface_ha: 4.54,
    surface_m2: 45400,
    commune_insee: "33394",
    bio: true,
  },
  soil: {
    ph: 7.4,
    texture: { clay_pct: 24, silt_pct: 42, sand_pct: 34, texture_class: "Limon équilibré" },
    drainage: { class: "modere", available_water_capacity_mm: 130, hydromorphic: false },
    depth_and_stoniness: { useful_depth_cm: null, coarse_fragments_pct: 12 },
    fertility: {
      organic_matter_pct: 2.9,
      organic_carbon_g_kg: 16.8,
      nitrogen_g_kg: 1.5,
      phosphorus_mg_kg: null,
      potassium_mg_kg: null,
      cec_cmol_kg: 17,
    },
    salinity_and_limestone: { salinity_ds_m: null, active_limestone_pct: null },
    compaction: { bulk_density_g_cm3: 1.34 },
  },
  climate: {
    temperatures: {
      annual_mean_c: 13.8,
      min_extreme_c: -5.4,
      max_extreme_c: 39.2,
      growing_degree_days_base10: 1650,
      gdd_winter_crops: 3000,
      heat_days_per_year: 16,
      monthly_mean_c: [6, 7, 10, 13, 17, 20, 23, 23, 19, 15, 9, 6],
    },
    frost: {
      last_spring_frost_mm_dd: "03-25",
      first_autumn_frost_mm_dd: "11-18",
      frost_free_days: 238,
      frost_days_per_year: 24,
    },
    precipitation: {
      annual_mm: 780,
      heavy_rain_days_per_year: 3,
      rain_variability: 0.2,
      seasonal_mm: { spring: 200, summer: 140, autumn: 220, winter: 220 },
      monthly_mm: [80, 65, 65, 70, 65, 50, 45, 45, 70, 75, 75, 75],
    },
    evapotranspiration: {
      annual_etp_mm: 920,
      water_balance_mm: -140,
      summer_deficit_mm: 175,
      drought_events_per_year: 1.5,
      max_consecutive_dry_days: 22,
    },
    sunshine: {
      annual_hours: 2100,
      solar_radiation_mj_m2_day: 14.2,
      photoperiod_min_winter_hours: 8.7,
      photoperiod_max_summer_hours: 15.6,
    },
    wind: { mean_speed_kmh: 12.4, max_gust_kmh: 74, dominant_direction_deg: 280 },
  },
  relief_and_environment: {
    altitude_m: 65,
    slope_pct: 4.2,
    aspect_deg: 170,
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
    generated_at: "2026-12-05T19:45:00Z",
    sources: { soil: "SoilGrids 2.0", climate: "Open-Meteo", relief: "IGN RGE ALTI", history: "IGN RPG" },
  },
};

describe("ReportPdf generator", () => {
  it("generates a valid 4-page PDF summarizing all 7 tabs with polygon silhouette and region", () => {
    const recs = recommendCrops(sampleProfile, "rendement");
    const doc = buildReportPdf({
      profile: sampleProfile,
      recommendations: recs,
      surfaceHa: 4.54,
      detectedRegion: {
        commune: "Libourne",
        departmentCode: "33",
        regionCode: "75",
        regionName: "Nouvelle-Aquitaine",
      },
      geometry: {
        type: "Polygon",
        coordinates: [[[-0.156, 44.894], [-0.154, 44.894], [-0.154, 44.896], [-0.156, 44.896], [-0.156, 44.894]]],
      },
    });
    expect(doc.getNumberOfPages()).toBe(4);
    const raw = doc.output("datauristring");
    expect(raw.startsWith("data:application/pdf")).toBe(true);
    expect(raw.length).toBeGreaterThan(5000);
  });

  it("handles missing geometry and region gracefully", () => {
    const recs = recommendCrops(sampleProfile, "zero_intrant");
    const doc = buildReportPdf({ profile: sampleProfile, recommendations: recs, geometry: null });
    expect(doc.getNumberOfPages()).toBe(4);
  });

  it("dessine chaque morceau d'une parcelle en plusieurs polygones", () => {
    const carre = (x: number) => [[[x, 44], [x + 0.01, 44], [x + 0.01, 44.01], [x, 44.01], [x, 44]]];
    expect(contoursExterieurs({ type: "MultiPolygon", coordinates: [carre(0), carre(0.02)] })).toHaveLength(2);
    expect(contoursExterieurs({ type: "Polygon", coordinates: carre(0) })).toHaveLength(1);
    expect(contoursExterieurs(null)).toEqual([]);
    const recs = recommendCrops(sampleProfile, "rendement");
    const doc = buildReportPdf({
      profile: sampleProfile,
      recommendations: recs,
      geometry: { type: "MultiPolygon", coordinates: [carre(-0.156), carre(-0.14)] },
    });
    expect(doc.getNumberOfPages()).toBe(4);
  });

  it("reprend les chiffres de l'écran : référence du comparatif, réserve des aides, climat à la française", () => {
    const recs = recommendCrops(sampleProfile, "rendement");
    const txt = buildReportPdf({ profile: sampleProfile, recommendations: recs, surfaceHa: 4.54 }).output();
    // Espèce principale de la première association (orge + pois et blé dur + pois chiche sont à égalité)
    expect(txt).toMatch(/Marge [a-zéèê ]+ seule? \\\(référence\\\)/);
    expect(txt).toContain("Écart / ha par rapport à la référence");
    expect(txt).toContain("si cette parcelle était toute votre surface");
    expect(txt).toMatch(/13,8 -> 1\d,\d/);
  });
});
