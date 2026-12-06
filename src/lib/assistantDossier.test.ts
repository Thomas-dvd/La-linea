// Tests unitaires de lib/assistantDossier.
import { describe, expect, it } from "vitest";
import { recommendCrops, type ParcelProfile } from "../../Recommendation";
import type { RpgFeature } from "./data/rpg";
import { assistantDossier } from "./assistantDossier";
import { RESERVE_SURFACE_INCONNUE } from "./decision";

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

const parcel = {
  type: "Feature",
  geometry: { type: "Polygon", coordinates: [[[1.5, 48.2], [1.51, 48.2], [1.51, 48.21], [1.5, 48.21], [1.5, 48.2]]] },
  properties: { id_parcel: "TEST_1", code_cultu: "BTH", code_group: "1", surf_parc: 10 },
} as unknown as RpgFeature;

describe("assistantDossier", () => {
  const recommendation = recommendCrops(beauce);

  it("transmet les calculs TERRA de l'association retenue", () => {
    const chosen = recommendation.top_associations[0];
    const d = assistantDossier({ parcel, parcelHa: 10, profile: beauce, recommendation, chosenId: chosen.id, terresArablesHa: 40 });
    const json = JSON.stringify(d);
    expect(json).toContain(chosen.name);
    expect(json.length).toBeLessThan(60_000);
    expect(d).toHaveProperty("parcelle");
  });

  it("garde la réserve de la carte Aides PAC quand la surface de l'exploitation n'est pas saisie", () => {
    const chosen = recommendation.top_associations[0];
    const d = assistantDossier({ parcel, parcelHa: 10, profile: beauce, recommendation, chosenId: chosen.id, terresArablesHa: 40 });
    expect(d.parcelle.terres_arables_exploitation_ha).toBeNull();
    expect(JSON.stringify(d.parcelle)).toContain("toute votre surface");
    const a = d.associations[0];
    expect(a.aides.ecoregime.surfaceConnue).toBe(false);
    expect(a.aides.ecoregime).toHaveProperty("reserve", RESERVE_SURFACE_INCONNUE);
    const eco = a.aides.liste.find((x) => x.titre.startsWith("Écorégime"));
    expect(eco?.estimation_portee).toContain("si cette parcelle était toute votre surface");
    // Écorégime estimé sur la parcelle seule, pas sur la somme des parcelles enregistrées
    expect(a.exploitation.every((e) => "points_ecoregime_hypothese" in e)).toBe(true);
  });

  it("présente l'écorégime sans réserve quand la surface est saisie", () => {
    const chosen = recommendation.top_associations[0];
    const d = assistantDossier({
      parcel,
      parcelHa: 10,
      profile: beauce,
      recommendation,
      chosenId: chosen.id,
      terresArablesHa: 40,
      surfaceExploitationConnue: true,
    });
    expect(d.parcelle.terres_arables_exploitation_ha).toBe(40);
    const a = d.associations[0];
    expect(a.aides.ecoregime.surfaceConnue).toBe(true);
    expect(a.aides.ecoregime).not.toHaveProperty("reserve");
    expect(JSON.stringify(d)).not.toContain("toute votre surface");
  });

  it("reste utilisable sans profil ni prédictions", () => {
    const d = assistantDossier({ parcel, parcelHa: 10, profile: null, recommendation: null, chosenId: null, terresArablesHa: 10 });
    expect(JSON.stringify(d).length).toBeGreaterThan(10);
  });
});
