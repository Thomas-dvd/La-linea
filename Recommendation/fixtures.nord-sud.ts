/**
 * Profils de test « Nord » (Pévèle, proche de Bersée et Lille-Lesquin) et « Sud-Ouest » (Toulouse).
 * Températures et pluies mensuelles arrondies d'après les normales Météo-France 1991-2020
 * (Lille-Lesquin, Toulouse-Blagnac), légèrement refroidies pour la Pévèle (moyenne annuelle 10,5 °C).
 * Ce sont des profils de test, pas des données de parcelle réelles.
 */
import type { ParcelProfile } from "./types";

type Climate = {
  lat: number;
  lon: number;
  insee: string;
  temps: number[];
  rain: number[];
  etp: number;
  lastFrost: string;
  firstFrost: string;
  frostDays: number;
  frostFree: number;
  summerDeficit: number;
  heatDays: number;
  soil: { clay: number; silt: number; sand: number; ph: number; awc: number; label: string };
};

function build(c: Climate): ParcelProfile {
  const mean = Math.round((c.temps.reduce((a, b) => a + b, 0) / 12) * 10) / 10;
  const annual = c.rain.reduce((a, b) => a + b, 0);
  return {
    parcel: { id_parc: `TEST_${c.insee}`, lat: c.lat, lon: c.lon, surface_ha: 12, surface_m2: 120000, commune_insee: c.insee, bio: false },
    soil: {
      ph: c.soil.ph,
      texture: { clay_pct: c.soil.clay, silt_pct: c.soil.silt, sand_pct: c.soil.sand, texture_class: c.soil.label },
      drainage: { class: "modere", available_water_capacity_mm: c.soil.awc, hydromorphic: false },
      depth_and_stoniness: { useful_depth_cm: null, coarse_fragments_pct: 3 },
      fertility: { organic_matter_pct: 2.2, organic_carbon_g_kg: 13, nitrogen_g_kg: 1.3, phosphorus_mg_kg: null, potassium_mg_kg: null, cec_cmol_kg: 13 },
      salinity_and_limestone: { salinity_ds_m: null, active_limestone_pct: null },
      compaction: { bulk_density_g_cm3: 1.4 },
    },
    climate: {
      temperatures: {
        annual_mean_c: mean,
        min_extreme_c: null,
        max_extreme_c: null,
        growing_degree_days_base10: null,
        gdd_winter_crops: null,
        heat_days_per_year: c.heatDays,
        monthly_mean_c: c.temps,
      },
      frost: {
        last_spring_frost_mm_dd: c.lastFrost,
        first_autumn_frost_mm_dd: c.firstFrost,
        frost_free_days: c.frostFree,
        frost_days_per_year: c.frostDays,
      },
      precipitation: {
        annual_mm: annual,
        heavy_rain_days_per_year: 1,
        rain_variability: 0.18,
        seasonal_mm: {
          spring: c.rain[2] + c.rain[3] + c.rain[4],
          summer: c.rain[5] + c.rain[6] + c.rain[7],
          autumn: c.rain[8] + c.rain[9] + c.rain[10],
          winter: c.rain[11] + c.rain[0] + c.rain[1],
        },
        monthly_mm: c.rain,
      },
      evapotranspiration: {
        annual_etp_mm: c.etp,
        water_balance_mm: annual - c.etp,
        summer_deficit_mm: c.summerDeficit,
        drought_events_per_year: null,
        max_consecutive_dry_days: null,
      },
      sunshine: { annual_hours: null, solar_radiation_mj_m2_day: null, photoperiod_min_winter_hours: null, photoperiod_max_summer_hours: null },
      wind: { mean_speed_kmh: null, max_gust_kmh: null, dominant_direction_deg: null },
    },
    relief_and_environment: {
      altitude_m: 40,
      slope_pct: 1,
      aspect_deg: null,
      hedgerows_present: null,
      shade_level: null,
      windbreak_present: null,
      wetland_proximity: null,
    },
    history: {
      previous_crop: { year: 2025, code_cultu: "BTH", label: "Blé tendre", botanical_family: "Poaceae", catch_crops: [] },
      rotation_history: [{ year: 2025, code_cultu: "BTH", label: "Blé tendre" }],
      local_sanitary_pressures: { pests: [], diseases: [] },
    },
    metadata: { generated_at: "2026-12-06T00:00:00Z", sources: { soil: "test", climate: "test", relief: "test", history: "test" } },
  } as unknown as ParcelProfile;
}

/** Pévèle (59), limon profond : 10,5 °C de moyenne, 50 jours de gel. */
export const PROFILE_NORD_PEVELE: ParcelProfile = build({
  lat: 50.48,
  lon: 3.15,
  insee: "59071",
  temps: [3.5, 3.9, 6.6, 9.2, 12.9, 15.7, 17.9, 17.8, 14.9, 11.1, 7.0, 4.1],
  rain: [62, 52, 55, 48, 60, 64, 66, 64, 60, 68, 72, 72],
  etp: 680,
  lastFrost: "04-25",
  firstFrost: "10-25",
  frostDays: 50,
  frostFree: 182,
  summerDeficit: 120,
  heatDays: 3,
  soil: { clay: 18, silt: 70, sand: 12, ph: 6.9, awc: 190, label: "Limon" },
});

/** Lauragais près de Toulouse (31), argilo-calcaire : 14,2 °C de moyenne. */
export const PROFILE_SUD_OUEST_TOULOUSE: ParcelProfile = build({
  lat: 43.6,
  lon: 1.44,
  insee: "31555",
  temps: [6.0, 7.0, 10.2, 12.6, 16.4, 20.3, 22.7, 22.7, 19.4, 15.3, 9.9, 6.8],
  rain: [52, 42, 50, 68, 75, 60, 38, 45, 50, 58, 52, 52],
  etp: 900,
  lastFrost: "03-25",
  firstFrost: "11-15",
  frostDays: 25,
  frostFree: 234,
  summerDeficit: 260,
  heatDays: 12,
  soil: { clay: 32, silt: 40, sand: 28, ph: 7.6, awc: 170, label: "Argilo-calcaire" },
});
