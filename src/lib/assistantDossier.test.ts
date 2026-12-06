// Tests unitaires de lib/assistantDossier.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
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

// Profil avec les champs ajoutés par la PR : origine des valeurs, service climat, réserve utile sur 100 cm
const complet = makeProfile({
  ...beauce,
  soil: {
    ...beauce.soil,
    drainage: {
      ...beauce.soil.drainage,
      available_water_capacity_depth_cm: 100,
      available_water_capacity_method:
        "Saxton & Rawls (2006) par horizon SoilGrids sur 100 cm supposés (profondeur réelle non mesurée), cailloux déduits",
      class_method: "présumé d'après la texture de surface (sable ≥ 65 % : filtrant ; argile ≥ 40 % : hydromorphe)",
    },
  },
  climate: {
    ...beauce.climate,
    provider: "nasa-power",
    reference_period: "1991-2020",
    evapotranspiration: { ...beauce.climate.evapotranspiration, et0_method: "Hargreaves-Samani (FAO-56 éq. 52)" },
  },
  history: {
    previous_crop: { year: 2025, code_cultu: "MIS", label: "Maïs", botanical_family: "Poaceae", catch_crops: [] },
    rotation_history: [
      { year: 2025, code_cultu: "MIS", label: "Maïs" },
      { year: 2024, code_cultu: "BTH", label: "Blé tendre" },
    ],
    local_sanitary_pressures: { pests: [], diseases: [] },
  },
  metadata: {
    ...beauce.metadata,
    origins: { soil: "valeur_type", climate: "service", relief: "service", history: "service" },
    fallback_sources: ["soil"],
  },
} as Partial<ParcelProfile>);

describe("assistantDossier : fiabilité des informations transmises", () => {
  const recommendation = recommendCrops(complet);
  const d = assistantDossier({ parcel, parcelHa: 10, profile: complet, recommendation, chosenId: null, terresArablesHa: 10 });

  it("indique l'origine des valeurs, avec la mention de valeur type", () => {
    expect(d.parcelle.origine_des_valeurs).toMatchObject({ sol: "valeur type, donnée indisponible", climat: "service" });
    expect(d.parcelle.origine_des_valeurs?.avertissement).toContain("Valeurs types");
  });

  it("donne la source et la méthode du climat", () => {
    expect(d.parcelle.climat).toMatchObject({ service: expect.stringContaining("NASA POWER"), periode_reference: "1991-2020" });
    expect(d.parcelle.climat?.methode_etp).toContain("Hargreaves");
    expect(d.parcelle.climat?.source).toBe("Open-Meteo");
  });

  it("précise la réserve utile sur 100 cm supposés et le drainage présumé", () => {
    expect(d.parcelle.sol).toMatchObject({ reserve_utile_profondeur_cm: 100, drainage: "modéré" });
    expect(d.parcelle.sol?.reserve_utile_methode).toContain("100 cm supposés");
    expect(d.parcelle.sol?.drainage_methode).toContain("présumé");
  });

  it("garde une méthode explicite pour les profils enregistrés sans ces champs", () => {
    const ancien = assistantDossier({ parcel, parcelHa: 10, profile: beauce, recommendation, chosenId: null, terresArablesHa: 10 });
    expect(ancien.parcelle.sol?.drainage_methode).toContain("présumé");
    expect(ancien.parcelle.sol?.reserve_utile_methode).toContain("non mesurée");
    expect(ancien.parcelle.origine_des_valeurs?.sol).toBe("service");
  });

  it("transmet les alertes de rotation et la référence de comparaison", () => {
    const alertes = d.associations.flatMap((a) => a.alertes_rotation);
    expect(alertes.some((w) => w.includes("après maïs"))).toBe(true);
    for (const a of d.associations) {
      if (a.economie.marge_non_chiffree) expect(a.economie.reference_de_comparaison).toBeNull();
      else expect(a.economie.reference_de_comparaison?.base).toMatch(/seul\(e\) sur ce champ|Repère de marge par défaut/);
    }
  });

  it("garde la réserve « si cette parcelle était toute votre surface » et la campagne des montants", () => {
    const aides = d.associations[0].aides;
    expect(aides.campagne).toBe(2026);
    expect(aides.annees_des_montants).toMatch(/2026.*2025/);
    expect(aides.ecoregime.surfaceConnue).toBe(false);
    expect(aides.ecoregime.reserve).toMatch(/si cette parcelle était toute votre surface/i);
    const eco = aides.liste.find((x) => x.titre.startsWith("Écorégime"));
    expect(eco?.montant).toMatch(/indicatif/i);
    expect(eco?.estimation_hypothese).toContain("si cette parcelle était toute votre surface");
  });

  it("n'ajoute pas la réserve quand la surface de l'exploitation est connue", () => {
    const d2 = assistantDossier({ parcel, parcelHa: 10, profile: complet, recommendation, chosenId: null, terresArablesHa: 80, surfaceExploitationConnue: true });
    expect(d2.associations[0].aides.ecoregime.surfaceConnue).toBe(true);
    expect(d2.associations[0].aides.ecoregime).not.toHaveProperty("reserve");
  });
});

describe("prompt système de l'assistant", () => {
  const source = readFileSync(fileURLToPath(new URL("../../api/copilot.ts", import.meta.url)), "utf8");
  const debut = source.indexOf("const SYSTEM = `");
  const prompt = source.slice(debut, source.indexOf("`;", debut));

  it("interdit de présenter une estimation comme une certitude", () => {
    expect(prompt).toContain("Ne présente jamais une estimation comme une certitude");
    expect(prompt).toContain("valeur type, donnée indisponible");
    expect(prompt).toContain("profondeur supposée");
    expect(prompt).toContain("drainage est présumé");
  });

  it("interdit d'inventer une source", () => {
    expect(prompt).toContain("N'invente jamais de source");
  });

  it("demande la référence de comparaison, la campagne des aides et la réserve sur la surface", () => {
    expect(prompt).toContain("référence de comparaison");
    expect(prompt).toContain("alertes de rotation");
    expect(prompt).toContain("si cette parcelle était toute votre surface");
    expect(prompt).toContain("campagne et l'année du montant");
  });
});
